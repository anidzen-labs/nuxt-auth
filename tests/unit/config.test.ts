import { describe, expect, it } from 'vitest'
import { AuthConfigError, normalizeAuthOptions, type AuthModuleOptions } from '../../src/runtime/shared/config'

const COOKIE: AuthModuleOptions = { session: { cookie: { name: 'app_session' } } }

function issuesOf(options: AuthModuleOptions): string[] {
  try {
    normalizeAuthOptions(options)
  }
  catch (error) {
    if (error instanceof AuthConfigError) return error.issues
    throw error
  }
  throw new Error('expected normalizeAuthOptions to throw')
}

describe('normalizeAuthOptions', () => {
  it('mounts login, logout and me with the documented defaults', () => {
    const { config, client, middleware } = normalizeAuthOptions(COOKIE)

    expect(Object.keys(config.endpoints).sort()).toEqual(['login', 'logout', 'me'])
    expect(config.endpoints.login).toMatchObject({
      route: '/api/auth/login',
      method: 'POST',
      path: '/login/',
      session: 'none',
      token: 'set',
      user: 'pointer',
      forwardBody: true,
      bestEffort: false,
    })
    expect(config.endpoints.me).toMatchObject({ route: '/api/auth/me', method: 'GET', session: 'required', token: 'none', user: 'body', forwardBody: false })
    expect(config.endpoints.logout).toMatchObject({ session: 'optional', token: 'clear', user: 'none', bestEffort: true })

    expect(config.upstream).toEqual({ driver: 'bff', name: '', baseURL: '', prefix: '/auth', timeout: 15_000, attach: true })
    expect(config.session.pointers).toEqual({ token: ['token'], expiresAt: ['expires_at'], expiresIn: ['expires_in'], user: ['user'] })
    expect(config.session).toMatchObject({ jwt: true, refresh: undefined })
    expect(config.session).toMatchObject({ header: 'authorization', scheme: 'Bearer' })
    expect(config.session.cookie).toEqual({ name: 'app_session', path: '/', domain: undefined, sameSite: 'lax', secure: 'auto', maxAge: undefined, partitioned: false })

    expect(middleware).toEqual({ global: false, name: 'auth', guestName: 'guest' })
    expect(client).toMatchObject({
      basePath: '/api/auth',
      pages: { login: '/login', home: '/' },
      redirectQuery: 'redirect',
      loadStrategy: 'lazy',
      localize: true,
    })
    expect(client && client.endpoints.me).toEqual({ route: '/api/auth/me', method: 'GET' })
  })

  it('keeps backend errors in the envelope unless told to pass them through', () => {
    expect(normalizeAuthOptions(COOKIE).config.errors).toEqual({ upstream: 'envelope' })
    expect(normalizeAuthOptions({ ...COOKIE, errors: { upstream: 'passthrough' } }).config.errors).toEqual({ upstream: 'passthrough' })
    expect(issuesOf({ ...COOKIE, errors: { upstream: 'raw' as never } })).toContain('`errors.upstream` must be "envelope" or "passthrough", got "raw".')
  })

  it('refuses to invent a cookie name', () => {
    expect(issuesOf({})[0]).toContain('`session.cookie.name` is required')
  })

  it('takes a string as the upstream path of a known endpoint and keeps the rest of it', () => {
    const { config } = normalizeAuthOptions({ ...COOKIE, endpoints: { login: '/sign-in/' } })

    expect(config.endpoints.login).toMatchObject({ path: '/sign-in/', route: '/api/auth/login', token: 'set', user: 'pointer' })
  })

  it('adds an app endpoint with the safe defaults and derives its body and route', () => {
    const { config, client } = normalizeAuthOptions({
      ...COOKIE,
      endpoints: {
        'password': { path: '/password/', token: 'set' },
        'logout-all': { path: '/logout-all/', token: 'clear' },
      },
    })

    expect(config.endpoints.password).toMatchObject({
      route: '/api/auth/password',
      method: 'POST',
      session: 'required',
      token: 'set',
      user: 'none',
      forwardBody: true,
      bestEffort: false,
    })
    expect(config.endpoints['logout-all']).toMatchObject({ bestEffort: true, session: 'required' })
    expect(client && Object.keys(client.endpoints).sort()).toEqual(['login', 'logout', 'logout-all', 'me', 'password'])
  })

  it('removes an endpoint set to false, except me', () => {
    const { config } = normalizeAuthOptions({ ...COOKIE, endpoints: { logout: false } })

    expect(config.endpoints.logout).toBeUndefined()
    expect(issuesOf({ ...COOKIE, endpoints: { me: false } })[0]).toContain('`endpoints.me` cannot be removed')
  })

  it('rejects two endpoints answering one route and method', () => {
    const issues = issuesOf({ ...COOKIE, endpoints: { 'sign-in': { route: '/api/auth/login', method: 'POST' } } })

    expect(issues[0]).toMatch(/both answer `POST \/api\/auth\/login`/)
  })

  it('enforces the browser rules behind the __Host- prefix', () => {
    const issues = issuesOf({ session: { cookie: { name: '__Host-session', domain: 'example.com', path: '/app', secure: false } } })

    expect(issues).toHaveLength(3)
    expect(issues.join('\n')).toContain('without a `domain`')
    expect(issues.join('\n')).toContain('`path: "/"`')
    expect(issues.join('\n')).toContain('secure cookie')
  })

  it('forces a __Secure- cookie secure instead of trusting the environment', () => {
    const { config } = normalizeAuthOptions({ session: { cookie: { name: '__Secure-session' } } })

    expect(config.session.cookie.secure).toBe(true)
  })

  it('rejects a cross-site cookie that browsers would drop', () => {
    expect(issuesOf({ session: { cookie: { name: 'app_session', sameSite: 'none', secure: false } } })[0]).toContain('needs `secure: true`')
  })

  it('warns about a fetch driver with no address and about a bff driver with one', () => {
    expect(normalizeAuthOptions({ ...COOKIE, upstream: { driver: 'fetch' } }).warnings[0]).toContain('NUXT_AUTH_UPSTREAM_BASE_URL')
    expect(normalizeAuthOptions({ ...COOKIE, upstream: { driver: 'bff', baseURL: 'http://api.internal' } }).warnings[0]).toContain('ignored by the `bff` driver')
  })

  it('reports every bad value at once instead of failing on the first', () => {
    const issues = issuesOf({
      basePath: '/',
      upstream: { driver: 'fetch', baseURL: 'api.internal', timeout: 0 },
      session: { cookie: { name: 'has space' }, header: 'not a header', pointers: { token: 'token' } },
      endpoints: { Bad_Name: { path: '/x/' } },
    })

    expect(issues).toHaveLength(7)
  })

  it('keeps a pointer that reads the whole document and one that is escaped', () => {
    const { config } = normalizeAuthOptions({
      ...COOKIE,
      session: { cookie: { name: 'app_session' }, pointers: { token: '', expiresAt: false, user: '/data/current~1user' } },
    })

    expect(config.session.pointers).toEqual({ token: [], expiresAt: undefined, expiresIn: undefined, user: ['data', 'current/user'] })
  })

  it('normalizes routes, prefixes and methods that were written loosely', () => {
    const { config } = normalizeAuthOptions({
      basePath: 'auth/',
      upstream: { driver: 'fetch', baseURL: 'http://api.internal/', prefix: 'v1/auth/' },
      session: { cookie: { name: 'app_session', path: '/panel/' }, header: 'X-Session' },
      endpoints: { me: { path: '/whoami/', method: 'get' as 'GET' } },
    })

    expect(config.basePath).toBe('/auth')
    expect(config.endpoints.me!.route).toBe('/auth/me')
    expect(config.upstream).toMatchObject({ baseURL: 'http://api.internal', prefix: '/v1/auth' })
    expect(config.session.header).toBe('x-session')
    expect(config.session.cookie.path).toBe('/panel')
  })
})
