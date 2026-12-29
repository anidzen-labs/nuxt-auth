import { deleteCookie, getCookie, setCookie, type H3Event } from 'h3'
import { readPointer } from '../../shared/pointer'
import type { ResolvedCookie, ResolvedSession } from '../../shared/types'
import type { AuthLogger } from './context'

/** Below this an epoch timestamp is seconds, above it milliseconds. The boundary is the
 * year 33658 in seconds and 2001 in milliseconds, so no real expiry is ambiguous. */
const EPOCH_MS_THRESHOLD = 1e12

export function readSessionToken(event: H3Event, cookie: ResolvedCookie): string | null {
  return getCookie(event, cookie.name) || null
}

/**
 * Turns whatever the backend called an expiry into a `Date`. ISO strings, epoch seconds and
 * epoch milliseconds all appear in the wild, and a backend that sends none is saying "this
 * token lives as long as the browser session".
 */
export function parseExpiry(value: unknown): Date | undefined {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? undefined : value

  if (typeof value === 'number' && Number.isFinite(value)) {
    return new Date(value < EPOCH_MS_THRESHOLD ? value * 1000 : value)
  }

  if (typeof value === 'string' && value !== '') {
    const numeric = Number(value)
    if (Number.isFinite(numeric) && /^\d+$/.test(value)) {
      return new Date(numeric < EPOCH_MS_THRESHOLD ? numeric * 1000 : numeric)
    }
    const parsed = new Date(value)
    return Number.isNaN(parsed.getTime()) ? undefined : parsed
  }

  return undefined
}

/**
 * Nuxt writes `undefined` into `runtimeConfig` as `''`, so that an env variable can fill the
 * key in later. An unset `maxAge` therefore arrives here as an empty string, and `'' * 1000`
 * is `0`: read naively it caps every cookie at the moment it was issued, and the session
 * ends on the next request.
 */
function resolveCap(maxAge: unknown, now: number): Date | undefined {
  const seconds = typeof maxAge === 'number' ? maxAge : Number(maxAge)
  return Number.isFinite(seconds) && seconds > 0 ? new Date(now + seconds * 1000) : undefined
}

function resolveExpiry(expiresAt: unknown, cookie: ResolvedCookie, now: number, logger: AuthLogger): Date | undefined {
  const backend = parseExpiry(expiresAt)
  const cap = resolveCap(cookie.maxAge, now)

  if (backend && backend.getTime() <= now) {
    // Storing it would put the app in a loop: the cookie is gone by the time the next
    // request reads it, so the login lands back on the login form with nothing to show.
    logger.warn(`The backend issued a token that expired at ${backend.toISOString()}. Keeping it for this browser session only.`)
    return cap
  }

  if (backend && cap) return backend < cap ? backend : cap
  return backend ?? cap
}

/**
 * The `exp` claim of a JWT, or `undefined` for anything else. Not a verification: the
 * backend checks the signature on every request. The claim only decides how long the cookie
 * lives and when to refresh, and a forged one can do no more than end its own session early.
 */
export function jwtExpiry(token: string): Date | undefined {
  const parts = token.split('.')
  if (parts.length !== 3 || !parts[1]) return undefined
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/')
    const json = atob(base64)
    const exp = (JSON.parse(json) as { exp?: unknown }).exp
    return typeof exp === 'number' && Number.isFinite(exp) ? new Date(exp * 1000) : undefined
  }
  catch {
    return undefined
  }
}

/**
 * When the token in an answer expires: an absolute `expiresAt`, a relative `expiresIn`
 * (OAuth 2), or the `exp` of the token itself, in that order. A relative lifetime read as an
 * epoch would put every OAuth expiry in 1970.
 */
export function expiryOf(answer: unknown, token: string, session: ResolvedSession, now: number): Date | undefined {
  const { pointers } = session
  const absolute = pointers.expiresAt ? parseExpiry(readPointer(answer, pointers.expiresAt)) : undefined
  if (absolute) return absolute

  const relative = pointers.expiresIn ? readPointer(answer, pointers.expiresIn) : undefined
  const seconds = typeof relative === 'string' ? Number(relative) : relative
  if (typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0) return new Date(now + seconds * 1000)

  return session.jwt ? jwtExpiry(token) : undefined
}

export function writeSessionToken(
  event: H3Event,
  session: ResolvedSession,
  token: string,
  expiresAt: unknown,
  options: { dev: boolean, now: number, logger: AuthLogger },
): void {
  const { cookie } = session

  setCookie(event, cookie.name, token, {
    // Not configurable. A token the page's own JavaScript can read is a token any script on
    // the page can read, and the whole point of keeping it here is that the browser cannot.
    httpOnly: true,
    secure: cookie.secure === 'auto' ? !options.dev : cookie.secure,
    sameSite: cookie.sameSite,
    path: cookie.path,
    domain: cookie.domain || undefined,
    partitioned: cookie.partitioned || undefined,
    expires: resolveExpiry(expiresAt, cookie, options.now, options.logger),
  })
}

export function readRefreshToken(event: H3Event, session: ResolvedSession): string | null {
  return session.refresh ? getCookie(event, session.refresh.cookie.name) || null : null
}

/** The refresh token outlives the access token: its own cookie with its own lifetime. */
export function writeRefreshToken(event: H3Event, session: ResolvedSession, token: string, options: { dev: boolean, now: number, logger: AuthLogger }): void {
  if (!session.refresh) return
  const cookie = session.refresh.cookie
  setCookie(event, cookie.name, token, {
    httpOnly: true,
    secure: cookie.secure === 'auto' ? !options.dev : cookie.secure,
    sameSite: cookie.sameSite,
    path: cookie.path,
    domain: cookie.domain || undefined,
    partitioned: cookie.partitioned || undefined,
    expires: resolveExpiry(session.jwt ? jwtExpiry(token) : undefined, cookie, options.now, options.logger),
  })
}

/** Cleared with the attributes it was written with: a browser matches a deletion by name,
 * path and domain, and drops one that does not line up. */
export function clearSessionToken(event: H3Event, cookie: ResolvedCookie, dev: boolean): void {
  deleteCookie(event, cookie.name, {
    httpOnly: true,
    secure: cookie.secure === 'auto' ? !dev : cookie.secure,
    sameSite: cookie.sameSite,
    path: cookie.path,
    domain: cookie.domain || undefined,
    partitioned: cookie.partitioned || undefined,
  })
}

export function clearRefreshToken(event: H3Event, session: ResolvedSession, dev: boolean): void {
  if (session.refresh) clearSessionToken(event, session.refresh.cookie, dev)
}
