import { createError, setResponseStatus, type H3Error, type H3Event } from 'h3'
import { AuthErrorCode, authEnvelope, isAuthEnvelope, type AuthErrorEnvelope } from '../../shared/errors'
import type { UpstreamErrorMode } from '../../shared/types'

/** Messages a signed-out visitor is allowed to read. Nothing here names a backend. */
const PUBLIC_MESSAGES: Record<string, string> = {
  [AuthErrorCode.NotConfigured]: 'Authentication is not configured.',
  [AuthErrorCode.NoSession]: 'Not signed in.',
  [AuthErrorCode.Unauthorized]: 'Not signed in.',
  [AuthErrorCode.InvalidResponse]: 'Signing in failed.',
  [AuthErrorCode.RequestFailed]: 'The request failed.',
  [AuthErrorCode.BadGateway]: 'The authentication service is unavailable.',
}

export interface AuthFailure {
  status: number
  /** An envelope, or in `passthrough` mode the backend's own 4xx body. */
  body: AuthErrorEnvelope | Record<string, unknown> | unknown[]
}

export function authFailure(status: number, code: string, details?: Record<string, string[]>): AuthFailure {
  return { status, body: authEnvelope(code, PUBLIC_MESSAGES[code] ?? 'The request failed.', details) }
}

/**
 * Decides what the browser gets when the backend refused. A 4xx is the backend talking to
 * the person who made the request ("wrong password", "this account is suspended") and is
 * passed through whole, so the form can render the field errors it carries. In `envelope`
 * mode only a body already in the envelope shape counts; in `passthrough` mode any JSON body
 * does, because a backend with its own error format also puts things there a form needs, like
 * the challenge token of a second login step. Anything else is the backend talking to us: a
 * Django traceback, an HTML page from a proxy, a status the upstream invented. That never
 * reaches an anonymous visitor.
 */
export function failureFromUpstream(status: number, body: unknown, mode: UpstreamErrorMode = 'envelope'): AuthFailure {
  if (status >= 400 && status < 500 && isAuthEnvelope(body)) return { status, body }
  if (status >= 400 && status < 500 && mode === 'passthrough' && isJsonBody(body)) return { status, body }
  if (status >= 400 && status < 500) return authFailure(status, status === 401 ? AuthErrorCode.Unauthorized : AuthErrorCode.RequestFailed)
  return authFailure(502, AuthErrorCode.BadGateway)
}

/** What `readPayload` parsed as JSON. A string is text it could not, `null` an empty body. */
function isJsonBody(body: unknown): body is Record<string, unknown> | unknown[] {
  return typeof body === 'object' && body !== null
}

/** Writes a failure onto the response. Returning the body beats throwing: an `H3Error` is
 * wrapped by Nitro in its own envelope, and then a page has two shapes to parse. */
export function respondWithFailure(event: H3Event, failure: AuthFailure): AuthFailure['body'] {
  setResponseStatus(event, failure.status)
  return failure.body
}

/**
 * For the app's own server routes, which answer in their own shape and want a throw.
 * `data.code` is the module's code, the same vocabulary the envelope uses.
 */
export function createAuthError(status: number, code: string, message?: string): H3Error {
  return createError({
    statusCode: status,
    statusMessage: status === 401 ? 'Unauthorized' : 'Error',
    message: message ?? PUBLIC_MESSAGES[code] ?? 'The request failed.',
    data: { code },
  })
}
