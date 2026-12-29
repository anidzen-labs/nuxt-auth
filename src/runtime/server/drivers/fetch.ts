import { AuthErrorCode } from '../../shared/errors'
import { createAuthError } from '../core/errors'
import { readPayload } from '../core/payload'
import type { AuthDriver } from '../core/context'

/** For an app that talks to its backend directly. No allowlist, no retries: one request,
 * one timeout, and everything else is the caller's problem by design. */
export const driver: AuthDriver = async (request, runtime) => {
  const { baseURL, timeout } = runtime.config.upstream
  if (!baseURL) {
    throw createAuthError(500, AuthErrorCode.NotConfigured, '`upstream.baseURL` is empty: set NUXT_AUTH_UPSTREAM_BASE_URL.')
  }

  const headers = new Headers(request.headers)
  const hasBody = request.body !== undefined && request.body !== null
  if (hasBody && !headers.has('content-type')) headers.set('content-type', 'application/json')

  const response = await fetch(`${baseURL}${request.path}${request.query ? `?${request.query}` : ''}`, {
    method: request.method,
    headers,
    body: hasBody ? JSON.stringify(request.body) : undefined,
    redirect: 'manual',
    signal: AbortSignal.timeout(timeout),
  })

  return { status: response.status, body: await readPayload(response) }
}
