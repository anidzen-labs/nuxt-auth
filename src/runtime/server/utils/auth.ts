import type { H3Event } from 'h3'
import { AuthErrorCode } from '../../shared/errors'
import { clearRefreshToken, clearSessionToken, writeRefreshToken, writeSessionToken } from '../core/cookie'
import { createAuthError } from '../core/errors'
import { freshSessionToken } from '../core/refresh'
import { buildSessionHeader, getSessionToken } from '../core/session'
import { useAuthRuntime } from '../nitro'

export { createAuthError } from '../core/errors'
export { AuthErrorCode, getAuthErrorCode, isAuthError, isUnauthorized } from '../../shared/errors'

/** The backend token this request carries, or `null`. Read once per request. */
export function getAuthToken(event: H3Event): string | null {
  return getSessionToken(event, useAuthRuntime(event))
}

/**
 * The backend token of this request, renewed first when a refresh token is configured and
 * the access token is missing or about to expire. Use it in a server route that calls the
 * backend itself.
 */
export function getFreshAuthToken(event: H3Event): Promise<string | null> {
  return freshSessionToken(event, useAuthRuntime(event))
}

/** The same, for a route that has nothing to say to a signed-out caller. */
export function requireAuthToken(event: H3Event): string {
  const token = getAuthToken(event)
  if (!token) throw createAuthError(401, AuthErrorCode.NoSession)
  return token
}

/**
 * The session header for a request this app builds itself, e.g. a `bffFetch` in a server
 * route that is not one of this module's endpoints. Empty when there is no session, so it
 * spreads into a header object either way.
 */
export function getAuthHeaders(event: H3Event): Record<string, string> {
  const runtime = useAuthRuntime(event)
  const token = getSessionToken(event, runtime)
  return token ? { [runtime.config.session.header]: buildSessionHeader(token, runtime) } : {}
}

/** Writes the cookie from a token this app obtained by itself, e.g. after an OAuth callback. */
export function setAuthToken(event: H3Event, token: string, expiresAt?: string | number | Date, refreshToken?: string): void {
  const runtime = useAuthRuntime(event)
  const options = { dev: runtime.dev, now: runtime.now(), logger: runtime.logger }
  writeSessionToken(event, runtime.config.session, token, expiresAt, options)
  if (refreshToken) writeRefreshToken(event, runtime.config.session, refreshToken, options)
  event.context.auth = { ...event.context.auth, token }
}

export function clearAuthToken(event: H3Event): void {
  const runtime = useAuthRuntime(event)
  clearSessionToken(event, runtime.config.session.cookie, runtime.dev)
  clearRefreshToken(event, runtime.config.session, runtime.dev)
  event.context.auth = { ...event.context.auth, token: null }
}
