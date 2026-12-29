import { afterEach, describe, expect, it } from 'vitest'
import { jwtExpiry } from '../../src/runtime/server/core/cookie'
import { resetRenewals } from '../../src/runtime/server/core/refresh'
import type { AuthModuleOptions } from '../../src/runtime/shared/config'
import { createTestRuntime, readSetCookie, scriptedDriver, startAuth, type TestRuntime } from '../helpers/auth'

const NOW = Date.parse('2026-11-06T10:00:00Z')

/** An unsigned JWT with this `exp`: the module never verifies, the backend does. */
function jwt(exp: number, sub = '7'): string {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
  return `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub, exp })}.signature`
}

/** The answer of Momo identity: OAuth 2 token response, no user in it. */
const MOMO: AuthModuleOptions = {
  session: {
    cookie: { name: 'desk_session' },
    pointers: { token: '/access_token' },
    refresh: true,
  },
  endpoints: { login: '/login', logout: '/logout', me: '/me' },
}

const running: { close: () => Promise<void> }[] = []

afterEach(async () => {
  resetRenewals()
  await Promise.all(running.splice(0).map(server => server.close()))
})

async function serve(runtime: TestRuntime) {
  const server = await startAuth(runtime)
  running.push(server)
  return server
}

const me = (url: string, cookie: string) => fetch(`${url}/api/auth/me`, { headers: { cookie } })

describe('jwt', () => {
  it('reads exp of a JWT and ignores anything that is not one', () => {
    expect(jwtExpiry(jwt(1_800_000_000))?.toISOString()).toBe('2027-01-15T08:00:00.000Z')
    expect(jwtExpiry('opaque-token')).toBeUndefined()
    expect(jwtExpiry('a.not-base64-json.c')).toBeUndefined()
  })

  it('sets the cookie from expires_in, not as an epoch, and keeps the refresh token apart', async () => {
    const access = jwt(NOW / 1000 + 900)
    const runtime = createTestRuntime(MOMO, {
      now: () => NOW,
      driver: scriptedDriver([{ status: 200, body: { access_token: access, refresh_token: 'r1', expires_in: 900, token_type: 'Bearer' } }]),
    })
    const { url } = await serve(runtime)

    const response = await fetch(`${url}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"email":"a@b.c","password":"x"}' })
    const session = readSetCookie(response, 'desk_session')!
    const refresh = readSetCookie(response, 'desk_session_refresh')!

    expect(response.status).toBe(204)
    expect(session.value).toBe(access)
    expect(new Date(String(session.attributes.expires)).toISOString()).toBe('2026-11-06T10:15:00.000Z')
    expect(refresh).toMatchObject({ value: 'r1', attributes: { httponly: true, samesite: 'Lax' } })
    expect(new Date(String(refresh.attributes.expires)).toISOString()).toBe('2026-12-06T10:00:00.000Z')
  })

  it('takes the expiry from the token when the answer has none', async () => {
    const access = jwt(NOW / 1000 + 300)
    const runtime = createTestRuntime({ session: { cookie: { name: 'desk_session' } } }, {
      now: () => NOW,
      driver: scriptedDriver([{ status: 200, body: { token: access, user: { id: 1 } } }]),
    })
    const { url } = await serve(runtime)

    const response = await fetch(`${url}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })

    expect(new Date(String(readSetCookie(response, 'desk_session')!.attributes.expires)).toISOString()).toBe('2026-11-06T10:05:00.000Z')
  })
})

describe('refresh', () => {
  it('renews an access token about to expire before the call, and rotates the refresh token', async () => {
    const old = jwt(NOW / 1000 + 30)
    const renewed = jwt(NOW / 1000 + 900)
    const runtime = createTestRuntime(MOMO, {
      now: () => NOW,
      driver: scriptedDriver(call => call.path === '/auth/refresh/'
        ? { status: 200, body: { access_token: renewed, refresh_token: 'r2', expires_in: 900 } }
        : { status: 200, body: { id: 7, authorization: call.headers.authorization } }),
    })
    const { url } = await serve(runtime)

    const response = await me(url, `desk_session=${old}; desk_session_refresh=r1`)

    expect(await response.json()).toEqual({ id: 7, authorization: `Bearer ${renewed}` })
    expect(readSetCookie(response, 'desk_session')!.value).toBe(renewed)
    expect(readSetCookie(response, 'desk_session_refresh')!.value).toBe('r2')
    expect(runtime.calls[0]).toMatchObject({ path: '/auth/refresh/', method: 'POST', body: { refresh_token: 'r1' } })
  })

  it('renews once for parallel requests that carry the same refresh token', async () => {
    const renewed = jwt(NOW / 1000 + 900)
    let refreshes = 0
    const runtime = createTestRuntime(MOMO, {
      now: () => NOW,
      driver: async (request) => {
        if (request.path === '/auth/refresh/') {
          refreshes++
          await new Promise(resolve => setTimeout(resolve, 30))
          return { status: 200, body: { access_token: renewed, refresh_token: `r${refreshes + 1}`, expires_in: 900 } }
        }
        return { status: 200, body: { id: 7 } }
      },
    })
    const { url } = await serve(runtime)

    const answers = await Promise.all(Array.from({ length: 6 }, () => me(url, 'desk_session_refresh=r1')))

    expect(answers.map(r => r.status)).toEqual([200, 200, 200, 200, 200, 200])
    expect(refreshes).toBe(1)
    expect(new Set(answers.map(r => readSetCookie(r, 'desk_session_refresh')!.value))).toEqual(new Set(['r2']))
  })

  it('renews once after a 401 and repeats the call', async () => {
    const revoked = jwt(NOW / 1000 + 900, 'old')
    const renewed = jwt(NOW / 1000 + 900, 'new')
    const runtime = createTestRuntime(MOMO, {
      now: () => NOW,
      driver: scriptedDriver(call => call.path === '/auth/refresh/'
        ? { status: 200, body: { access_token: renewed, refresh_token: 'r2', expires_in: 900 } }
        : call.headers.authorization === `Bearer ${renewed}` ? { status: 200, body: { id: 7 } } : { status: 401, body: { error: { code: 'unauthenticated', message: 'No.', details: {} } } }),
    })
    const { url } = await serve(runtime)

    const response = await me(url, `desk_session=${revoked}; desk_session_refresh=r1`)

    expect(response.status).toBe(200)
    expect(runtime.calls.map(c => c.path)).toEqual(['/auth/me', '/auth/refresh/', '/auth/me'])
  })

  it('ends the session when the backend refuses the refresh token', async () => {
    const runtime = createTestRuntime(MOMO, {
      now: () => NOW,
      driver: scriptedDriver([{ status: 401, body: { error: { code: 'invalid_refresh', message: 'No.', details: {} } } }]),
    })
    const { url } = await serve(runtime)

    const response = await me(url, 'desk_session_refresh=stolen')

    expect(response.status).toBe(401)
    expect(readSetCookie(response, 'desk_session_refresh')!.attributes['max-age']).toBe('0')
  })

  it.each([404, 408, 429, 503])('keeps the cookies when the backend answers the refresh %i', async (status) => {
    const runtime = createTestRuntime(MOMO, {
      now: () => NOW,
      driver: scriptedDriver(call => call.path === '/auth/refresh/' ? { status } : { status: 200, body: { id: 7 } }),
    })
    const { url } = await serve(runtime)

    const response = await me(url, `desk_session=${jwt(NOW / 1000 + 10)}; desk_session_refresh=r1`)

    expect(response.status).toBe(200)
    expect(response.headers.getSetCookie()).toEqual([])
  })

  it.each([400, 401, 403, 422])('ends the session when the backend answers the refresh %i', async (status) => {
    const runtime = createTestRuntime(MOMO, { now: () => NOW, driver: scriptedDriver([{ status }]) })
    const { url } = await serve(runtime)

    const response = await me(url, 'desk_session_refresh=r1')

    expect(response.status).toBe(401)
    expect(readSetCookie(response, 'desk_session_refresh')!.attributes['max-age']).toBe('0')
  })

  it('keeps the cookies when the backend does not answer the refresh', async () => {
    const old = jwt(NOW / 1000 + 10)
    const runtime = createTestRuntime(MOMO, {
      now: () => NOW,
      driver: async (request) => {
        if (request.path === '/auth/refresh/') throw new Error('ECONNREFUSED')
        return { status: 200, body: { id: 7 } }
      },
    })
    const { url } = await serve(runtime)

    const response = await me(url, `desk_session=${old}; desk_session_refresh=r1`)

    expect(response.status).toBe(200)
    expect(readSetCookie(response, 'desk_session_refresh')).toBeUndefined()
  })

  it('gives up a refresh that never answers, so the session does not hang', async () => {
    const old = jwt(NOW / 1000 + 10)
    let refreshes = 0
    const runtime = createTestRuntime({ ...MOMO, session: { ...MOMO.session, refresh: { timeout: 0.05 } } }, {
      now: () => NOW,
      driver: async (request) => {
        if (request.path === '/auth/refresh/') {
          refreshes++
          return new Promise(() => undefined)
        }
        return { status: 200, body: { id: 7 } }
      },
    })
    const { url } = await serve(runtime)

    const first = await me(url, `desk_session=${old}; desk_session_refresh=r1`)
    const second = await me(url, `desk_session=${old}; desk_session_refresh=r1`)

    expect([first.status, second.status]).toEqual([200, 200])
    expect(refreshes).toBe(2)
    expect(runtime.logs.some(log => log.message.includes('no answer in 50 ms'))).toBe(true)
  })

  it('sends the refresh token to logout and clears both cookies', async () => {
    const runtime = createTestRuntime(MOMO, { now: () => NOW, driver: scriptedDriver([{ status: 204 }]) })
    const { url } = await serve(runtime)

    const response = await fetch(`${url}/api/auth/logout`, { method: 'POST', headers: { cookie: `desk_session=${jwt(NOW / 1000 + 900)}; desk_session_refresh=r1` } })

    expect(response.status).toBe(204)
    expect(runtime.calls[0]).toMatchObject({ path: '/auth/logout', body: { refresh_token: 'r1' } })
    expect(readSetCookie(response, 'desk_session')!.attributes['max-age']).toBe('0')
    expect(readSetCookie(response, 'desk_session_refresh')!.attributes['max-age']).toBe('0')
  })
})
