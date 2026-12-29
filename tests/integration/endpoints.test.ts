import { afterEach, describe, expect, it } from 'vitest'
import type { AuthModuleOptions } from '../../src/runtime/shared/config'
import { AuthErrorCode } from '../../src/runtime/shared/errors'
import { createTestRuntime, readSetCookie, scriptedDriver, startAuth, type TestRuntime } from '../helpers/auth'

const OPTIONS: AuthModuleOptions = {
  session: {
    cookie: { name: 'app_session' },
    pointers: { user: '/seller' },
  },
  endpoints: {
    password: { path: '/password/', token: 'set' },
    profile: { path: '/profile/', method: 'GET', user: 'body', query: true },
  },
}

const running: { close: () => Promise<void> }[] = []

afterEach(async () => {
  await Promise.all(running.splice(0).map(server => server.close()))
})

async function serve(runtime: TestRuntime) {
  const server = await startAuth(runtime)
  running.push(server)
  return server
}

function call(url: string, path: string, init: RequestInit = {}) {
  return fetch(`${url}${path}`, { redirect: 'manual', ...init })
}

function login(url: string, cookie?: string) {
  return call(url, '/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: JSON.stringify({ email: 'seller@example.com', password: 'secret' }),
  })
}

describe('login', () => {
  it('stores the token in an httpOnly cookie and answers with the user, not the token', async () => {
    const runtime = createTestRuntime(OPTIONS, {
      driver: scriptedDriver([{ status: 200, body: { token: 'session-token', expires_at: '2099-10-01T00:00:00Z', seller: { id: 7, email: 'seller@example.com' } } }]),
    })
    const { url } = await serve(runtime)

    const response = await login(url)

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ id: 7, email: 'seller@example.com' })

    const cookie = readSetCookie(response, 'app_session')!
    expect(cookie.value).toBe('session-token')
    expect(cookie.attributes).toMatchObject({ httponly: true, path: '/', samesite: 'Lax', secure: true })
    expect(new Date(String(cookie.attributes.expires)).toISOString()).toBe('2099-10-01T00:00:00.000Z')

    expect(runtime.calls[0]).toMatchObject({ path: '/auth/login/', method: 'POST', body: { email: 'seller@example.com', password: 'secret' } })
  })

  it('goes out without a session header even when the browser still holds a cookie', async () => {
    const runtime = createTestRuntime(OPTIONS, { driver: scriptedDriver([{ status: 200, body: { token: 'fresh', seller: { id: 7 } } }]) })
    const { url } = await serve(runtime)

    await login(url, 'app_session=stale-token')

    expect(runtime.calls[0]!.headers).toEqual({ accept: 'application/json' })
  })

  it('passes a 4xx envelope through so the form can name the field that is wrong', async () => {
    const body = { error: { code: 'invalid_credentials', message: 'Wrong email or password.', details: { email: ['Unknown.'] } } }
    const runtime = createTestRuntime(OPTIONS, { driver: scriptedDriver([{ status: 401, body }]) })
    const { url } = await serve(runtime)

    const response = await login(url)

    expect(response.status).toBe(401)
    expect(await response.json()).toEqual(body)
    expect(readSetCookie(response, 'app_session')).toBeUndefined()
  })

  it('hands a backend with its own error format its body back in passthrough mode', async () => {
    const challenge = { message: 'Confirm the login.', data: { token: 'otp-challenge' } }
    const runtime = createTestRuntime({ ...OPTIONS, errors: { upstream: 'passthrough' } }, {
      driver: scriptedDriver([{ status: 428, body: challenge }]),
    })
    const { url } = await serve(runtime)

    const response = await login(url)

    expect(response.status).toBe(428)
    expect(await response.json()).toEqual(challenge)
    expect(readSetCookie(response, 'app_session')).toBeUndefined()
  })

  it('never forwards a 5xx body to an anonymous visitor', async () => {
    const runtime = createTestRuntime(OPTIONS, {
      driver: scriptedDriver([{ status: 500, body: { error: { code: 'db_error', message: 'relation "users" does not exist' } } }]),
    })
    const { url } = await serve(runtime)

    const response = await login(url)

    expect(response.status).toBe(502)
    expect(JSON.stringify(await response.json())).not.toContain('relation')
    expect(runtime.logs.some(entry => entry.level === 'error')).toBe(true)
  })

  it('refuses a 200 with no token at the configured pointer instead of signing nobody in', async () => {
    const runtime = createTestRuntime(OPTIONS, { driver: scriptedDriver([{ status: 200, body: { access: 'elsewhere' } }]) })
    const { url } = await serve(runtime)

    const response = await login(url)

    expect(response.status).toBe(502)
    expect((await response.json()).error.code).toBe(AuthErrorCode.InvalidResponse)
    expect(readSetCookie(response, 'app_session')).toBeUndefined()
  })

  it('passes a 202 with a second step to the page and opens no session', async () => {
    const challenge = { challenge: 'c-1', methods: ['totp', 'email'], email_sent: true }
    const runtime = createTestRuntime(OPTIONS, { driver: scriptedDriver([{ status: 202, body: challenge }]) })
    const { url } = await serve(runtime)

    const response = await login(url)

    expect(response.status).toBe(202)
    expect(await response.json()).toEqual(challenge)
    expect(readSetCookie(response, 'app_session')).toBeUndefined()
  })

  it('caps the backend expiry with cookie.maxAge', async () => {
    const options = { ...OPTIONS, session: { ...OPTIONS.session, cookie: { name: 'app_session', maxAge: 60 } } }
    const runtime = createTestRuntime(options, {
      driver: scriptedDriver([{ status: 200, body: { token: 't', expires_at: '2030-01-01T00:00:00Z', seller: { id: 1 } } }]),
      now: () => Date.parse('2026-09-18T00:00:00Z'),
    })
    const { url } = await serve(runtime)

    const cookie = readSetCookie(await login(url), 'app_session')!

    expect(new Date(String(cookie.attributes.expires)).toISOString()).toBe('2026-09-18T00:01:00.000Z')
  })

  it('keeps the backend expiry when an unset maxAge arrives as the empty string Nuxt stores', async () => {
    const runtime = createTestRuntime(OPTIONS, {
      driver: scriptedDriver([{ status: 200, body: { token: 't', expires_at: '2026-09-25T00:00:00Z', seller: { id: 1 } } }]),
      now: () => Date.parse('2026-09-18T00:00:00Z'),
    })
    runtime.config.session.cookie.maxAge = '' as unknown as number
    runtime.config.session.cookie.domain = '' as unknown as undefined
    const { url } = await serve(runtime)

    const cookie = readSetCookie(await login(url), 'app_session')!

    expect(new Date(String(cookie.attributes.expires)).toISOString()).toBe('2026-09-25T00:00:00.000Z')
    expect(cookie.attributes.domain).toBeUndefined()
  })

  it('keeps a token the backend says has already expired for this browser session only', async () => {
    const runtime = createTestRuntime(OPTIONS, {
      driver: scriptedDriver([{ status: 200, body: { token: 't', expires_at: '2020-01-01T00:00:00Z', seller: { id: 1 } } }]),
    })
    const { url } = await serve(runtime)

    const cookie = readSetCookie(await login(url), 'app_session')!

    expect(cookie.attributes.expires).toBeUndefined()
    expect(runtime.logs.some(entry => entry.level === 'warn' && entry.message.includes('expired'))).toBe(true)
  })
})

describe('me', () => {
  it('answers 401 without asking the backend when there is no cookie', async () => {
    const runtime = createTestRuntime(OPTIONS)
    const { url } = await serve(runtime)

    const response = await call(url, '/api/auth/me')

    expect(response.status).toBe(401)
    expect((await response.json()).error.code).toBe(AuthErrorCode.NoSession)
    expect(runtime.calls).toHaveLength(0)
  })

  it('sends the token as a Bearer header and answers with the body as the user', async () => {
    const runtime = createTestRuntime(OPTIONS, { driver: scriptedDriver([{ status: 200, body: { id: 7, status: 'active' } }]) })
    const { url } = await serve(runtime)

    const response = await call(url, '/api/auth/me', { headers: { cookie: 'app_session=session-token' } })

    expect(await response.json()).toEqual({ id: 7, status: 'active' })
    expect(runtime.calls[0]).toMatchObject({ path: '/auth/me/', method: 'GET', headers: { authorization: 'Bearer session-token' } })
  })

  it('clears a cookie the backend rejected, so the next page load is not another 401', async () => {
    const runtime = createTestRuntime(OPTIONS, { driver: scriptedDriver([{ status: 401, body: { error: { code: 'unauthorized', message: 'Token expired.', details: {} } } }]) })
    const { url } = await serve(runtime)

    const response = await call(url, '/api/auth/me', { headers: { cookie: 'app_session=dead-token' } })

    expect(response.status).toBe(401)
    expect(readSetCookie(response, 'app_session')!.value).toBe('')
  })

  it('keeps the cookie when the backend is merely unreachable', async () => {
    const runtime = createTestRuntime(OPTIONS, { driver: () => Promise.reject(new Error('ECONNREFUSED')) })
    const { url } = await serve(runtime)

    const response = await call(url, '/api/auth/me', { headers: { cookie: 'app_session=good-token' } })

    expect(response.status).toBe(502)
    expect((await response.json()).error.code).toBe(AuthErrorCode.BadGateway)
    expect(readSetCookie(response, 'app_session')).toBeUndefined()
  })
})

describe('logout', () => {
  it('revokes the session upstream and clears the cookie', async () => {
    const runtime = createTestRuntime(OPTIONS, { driver: scriptedDriver([{ status: 204 }]) })
    const { url } = await serve(runtime)

    const response = await call(url, '/api/auth/logout', { method: 'POST', headers: { cookie: 'app_session=session-token' } })

    expect(response.status).toBe(204)
    expect(readSetCookie(response, 'app_session')!.value).toBe('')
    expect(runtime.calls[0]).toMatchObject({ path: '/auth/logout/', headers: { authorization: 'Bearer session-token' } })
  })

  it('still signs the browser out when the backend cannot be reached', async () => {
    const runtime = createTestRuntime(OPTIONS, { driver: () => Promise.reject(new Error('ECONNREFUSED')) })
    const { url } = await serve(runtime)

    const response = await call(url, '/api/auth/logout', { method: 'POST', headers: { cookie: 'app_session=session-token' } })

    expect(response.status).toBe(204)
    expect(readSetCookie(response, 'app_session')!.value).toBe('')
    expect(runtime.logs.some(entry => entry.level === 'warn' && entry.message.includes('cleared anyway'))).toBe(true)
  })

  it('does not ask the backend to revoke a session nobody has', async () => {
    const runtime = createTestRuntime(OPTIONS)
    const { url } = await serve(runtime)

    const response = await call(url, '/api/auth/logout', { method: 'POST' })

    expect(response.status).toBe(204)
    expect(runtime.calls).toHaveLength(0)
  })
})

describe('an endpoint the app added', () => {
  it('rotates the cookie when the answer carries a new token', async () => {
    const runtime = createTestRuntime(OPTIONS, { driver: scriptedDriver([{ status: 200, body: { token: 'rotated', expires_at: '2099-10-01T00:00:00Z' } }]) })
    const { url } = await serve(runtime)

    const response = await call(url, '/api/auth/password', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cookie': 'app_session=old-token' },
      body: JSON.stringify({ current_password: 'a', new_password: 'b' }),
    })

    expect(response.status).toBe(204)
    expect(readSetCookie(response, 'app_session')!.value).toBe('rotated')
    expect(runtime.calls[0]).toMatchObject({ body: { current_password: 'a', new_password: 'b' }, headers: { authorization: 'Bearer old-token' } })
  })

  it('needs a session by default, and forwards the query string when asked to', async () => {
    const runtime = createTestRuntime(OPTIONS, { driver: scriptedDriver([{ status: 200, body: { id: 7 } }]) })
    const { url } = await serve(runtime)

    expect((await call(url, '/api/auth/profile')).status).toBe(401)

    await call(url, '/api/auth/profile?expand=telegram', { headers: { cookie: 'app_session=t' } })
    expect(runtime.calls[0]!.query).toBe('expand=telegram')
  })
})

describe('hooks', () => {
  it('lets a hook add a header, replace the user, and see the failure the browser never does', async () => {
    const runtime = createTestRuntime(OPTIONS, { driver: scriptedDriver([{ status: 200, body: { id: 7 } }, { status: 500, body: { detail: 'boom' } }]) })
    const errors: unknown[] = []
    runtime.hooks['auth:request'].push(ctx => void (ctx.headers['x-tenant'] = ctx.endpoint.name))
    runtime.hooks['auth:session'].push(ctx => void (ctx.user = { ...(ctx.user as object), role: 'seller' }))
    runtime.hooks['auth:error'].push(ctx => void errors.push(ctx.upstream))
    const { url } = await serve(runtime)

    const me = await call(url, '/api/auth/me', { headers: { cookie: 'app_session=t' } })
    expect(await me.json()).toEqual({ id: 7, role: 'seller' })
    expect(runtime.calls[0]!.headers['x-tenant']).toBe('me')

    await call(url, '/api/auth/me', { headers: { cookie: 'app_session=t' } })
    expect(errors).toEqual([{ detail: 'boom' }])
  })
})
