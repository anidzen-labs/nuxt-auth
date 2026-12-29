import { afterEach, describe, expect, it } from 'vitest'
import { resetRenewals } from '../../src/runtime/server/core/refresh'
import { normalizeAuthOptions, type AuthModuleOptions } from '../../src/runtime/shared/config'
import { isLocalPath } from '../../src/runtime/shared/redirect'
import { createTestRuntime, scriptedDriver, startAuth, type TestRuntime } from '../helpers/auth'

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

const REFRESHING: AuthModuleOptions = {
  upstream: { driver: 'fetch', baseURL: 'http://backend.test' },
  session: { cookie: { name: 'app' }, refresh: true },
}

const expired = `x.${Buffer.from(JSON.stringify({ exp: 1 })).toString('base64url')}.y`

describe('a refresh that cannot be made keeps the session', () => {
  it.each([
    ['the access cookie is gone', 'app_refresh=r1'],
    ['the backend refuses the old access token', `app=${expired}; app_refresh=r1`],
  ])('answers 502 and keeps the cookies when %s', async (_, cookie) => {
    const { url } = await serve(createTestRuntime(REFRESHING, {
      driver: scriptedDriver(call => call.path === '/auth/refresh/' ? { status: 503 } : { status: 401 }),
    }))

    const response = await fetch(`${url}/api/auth/me`, { headers: { cookie } })

    expect(response.status).toBe(502)
    expect(response.headers.getSetCookie()).toEqual([])
  })
})

describe('the endpoints', () => {
  it('are never cached', async () => {
    const { url } = await serve(createTestRuntime(REFRESHING))

    const response = await fetch(`${url}/api/auth/me`)

    expect(response.headers.get('cache-control')).toBe('no-store')
  })

  it('refuse a login posted by another site', async () => {
    const runtime = createTestRuntime(REFRESHING)
    const { url } = await serve(runtime)

    const response = await fetch(`${url}/api/auth/login`, { method: 'POST', headers: { 'sec-fetch-site': 'cross-site' } })

    expect(response.status).toBe(403)
    expect(runtime.calls).toEqual([])
  })

  it('refuse a body over a megabyte', async () => {
    const runtime = createTestRuntime(REFRESHING)
    const { url } = await serve(runtime)

    const response = await fetch(`${url}/api/auth/login`, { method: 'POST', body: 'x'.repeat(1024 * 1024 + 1) })

    expect(response.status).toBe(413)
    expect(runtime.calls).toEqual([])
  })
})

describe('the return address after signing in', () => {
  it.each(['https://evil.example', '//evil.example', '/\\evil.example', '/\t/evil.example', 'evil', undefined])('refuses %j', (target) => {
    expect(isLocalPath(target)).toBe(false)
  })

  it('keeps a path of the app', () => {
    expect(isLocalPath('/orders?page=2#top')).toBe(true)
  })
})

describe('configuration', () => {
  it('refuses an endpoint that would hand the token to the page', () => {
    expect(() => normalizeAuthOptions({
      session: { cookie: { name: 'app' } },
      endpoints: { login: { user: 'body' } },
    })).toThrow(/token included/)
  })
})
