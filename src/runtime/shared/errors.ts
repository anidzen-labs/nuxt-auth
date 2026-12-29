/**
 * Codes this module puts in an error envelope itself. They carry the `auth_` prefix so a
 * page can tell them apart from a code the backend produced: everything a 4xx upstream
 * answer carries is passed through untouched, including its code.
 */
export const AuthErrorCode = {
  NotConfigured: 'auth_not_configured',
  NoSession: 'auth_no_session',
  Unauthorized: 'auth_unauthorized',
  InvalidResponse: 'auth_invalid_response',
  RequestFailed: 'auth_request_failed',
  BadGateway: 'auth_bad_gateway',
} as const

export type AuthErrorCode = typeof AuthErrorCode[keyof typeof AuthErrorCode]

/**
 * The body every endpoint of this module answers a failure with. One shape for a backend
 * error and for an error the module produced, because the page that renders it cannot know
 * which half of the request broke.
 */
export interface AuthErrorEnvelope {
  error: {
    code: string
    message: string
    details: Record<string, string[]>
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

export function isAuthEnvelope(value: unknown): value is AuthErrorEnvelope {
  if (!isRecord(value) || !isRecord(value.error)) return false
  return typeof value.error.code === 'string' && value.error.code !== ''
}

export function authEnvelope(code: string, message: string, details: Record<string, string[]> = {}): AuthErrorEnvelope {
  return { error: { code, message, details } }
}

/**
 * The code behind a failed request, wherever the caller happens to be holding it: an
 * `ofetch` rejection (`error.data`), an `H3Error` (`error.data`, or `error.data.data` once
 * Nitro has wrapped it), or the parsed body itself.
 */
export function getAuthErrorCode(error: unknown): string | undefined {
  if (isAuthEnvelope(error)) return error.error.code
  if (!isRecord(error)) return undefined

  const { data } = error
  if (isAuthEnvelope(data)) return data.error.code
  if (isRecord(data) && isAuthEnvelope(data.data)) return data.data.error.code
  return undefined
}

export function isAuthError(error: unknown, code?: string): boolean {
  const found = getAuthErrorCode(error)
  return found !== undefined && (code === undefined || found === code)
}

/**
 * Whether a failed request means "this session is not valid", as opposed to "the backend is
 * having a bad day". Guards and page error states branch on exactly this: a 401 sends
 * someone to the login form, everything else leaves them where they are.
 */
export function isUnauthorized(error: unknown): boolean {
  if (!isRecord(error)) return false
  const status = error.status ?? error.statusCode ?? (isRecord(error.response) ? error.response.status : undefined)
  return status === 401
}
