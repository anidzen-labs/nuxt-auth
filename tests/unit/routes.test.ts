import { describe, expect, it } from 'vitest'
import { normalizeAuthOptions } from '../../src/runtime/shared/config'
import { findEndpoint } from '../../src/runtime/shared/routes'

const { config } = normalizeAuthOptions({
  session: { cookie: { name: 'app_session' } },
  endpoints: { session: { route: '/api/auth/session', method: 'DELETE', token: 'clear' } },
})

describe('findEndpoint', () => {
  it('matches on route and method', () => {
    expect(findEndpoint(config.endpoints, '/api/auth/me', 'GET')?.name).toBe('me')
    expect(findEndpoint(config.endpoints, '/api/auth/session', 'DELETE')?.name).toBe('session')
    expect(findEndpoint(config.endpoints, '/api/auth/me', 'POST')).toBeUndefined()
  })

  it('ignores the query string and a trailing slash', () => {
    expect(findEndpoint(config.endpoints, '/api/auth/me/?next=1', 'get')?.name).toBe('me')
  })

  it('answers undefined for a path this module does not own', () => {
    expect(findEndpoint(config.endpoints, '/api/orders/', 'GET')).toBeUndefined()
  })
})
