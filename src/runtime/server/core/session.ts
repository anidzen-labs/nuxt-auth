import { getRequestHeader, readBody, setResponseHeader, setResponseStatus, type H3Event } from 'h3'
import { AuthErrorCode, getAuthErrorCode } from '../../shared/errors'
import { readPointer, readStringPointer } from '../../shared/pointer'
import type { ResolvedEndpoint } from '../../shared/types'
import { clearRefreshToken, clearSessionToken, expiryOf, readRefreshToken, readSessionToken, writeRefreshToken, writeSessionToken } from './cookie'
import type { AuthRequestContext, AuthRuntime, AuthSessionContext } from './context'
import { authFailure, failureFromUpstream, respondWithFailure, type AuthFailure } from './errors'
import { freshSessionToken } from './refresh'

const BODY_LIMIT = 1024 * 1024
const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

function isCrossSiteWrite(event: H3Event, runtime: AuthRuntime): boolean {
  const { config } = runtime
  return config.upstream.driver === 'fetch'
    && config.session.cookie.sameSite !== 'none'
    && UNSAFE_METHODS.has(event.method)
    && getRequestHeader(event, 'sec-fetch-site') === 'cross-site'
}

export function getSessionToken(event: H3Event, runtime: AuthRuntime): string | null {
  if (event.context.auth?.token !== undefined) return event.context.auth.token
  const token = readSessionToken(event, runtime.config.session.cookie)
  event.context.auth = { ...event.context.auth, token }
  return token
}

export function buildSessionHeader(token: string, runtime: AuthRuntime): string {
  const { scheme } = runtime.config.session
  return scheme ? `${scheme} ${token}` : token
}

export async function runAuthEndpoint(event: H3Event, endpoint: ResolvedEndpoint, runtime: AuthRuntime): Promise<unknown> {
  const { config, logger } = runtime
  const { session } = config
  const started = runtime.now()

  event.context.auth = { ...event.context.auth, internal: true }
  setResponseHeader(event, 'cache-control', 'no-store')

  if (isCrossSiteWrite(event, runtime)) {
    return respondWithFailure(event, authFailure(403, AuthErrorCode.RequestFailed))
  }
  if (Number(getRequestHeader(event, 'content-length') ?? 0) > BODY_LIMIT) {
    return respondWithFailure(event, authFailure(413, AuthErrorCode.RequestFailed))
  }

  let token = endpoint.session === 'none' ? getSessionToken(event, runtime) : await freshSessionToken(event, runtime)
  const refreshToken = readRefreshToken(event, session)
  if (endpoint.session === 'required' && !token) {
    if (event.context.auth.unreachable) return respondWithFailure(event, authFailure(502, AuthErrorCode.BadGateway))
    return respondWithFailure(event, authFailure(401, AuthErrorCode.NoSession))
  }

  if (!token && !refreshToken && endpoint.token === 'clear' && endpoint.session === 'optional') {
    clearSessionToken(event, session.cookie, runtime.dev)
    clearRefreshToken(event, session, runtime.dev)
    setResponseStatus(event, 204)
    return null
  }

  const headers: Record<string, string> = { accept: 'application/json' }
  const language = getRequestHeader(event, 'accept-language')
  if (language && language !== '*') headers['accept-language'] = language
  if (endpoint.session !== 'none' && token) headers[session.header] = buildSessionHeader(token, runtime)

  let body: unknown
  if (endpoint.forwardBody) {
    body = await readBody(event).catch(() => undefined)
  }
  if (endpoint.token === 'clear' && session.refresh?.logout && refreshToken) {
    body = { ...(body && typeof body === 'object' ? body : {}), [session.refresh.field]: refreshToken }
  }

  const requestContext: AuthRequestContext = { event, endpoint, headers }
  await runtime.callHook('auth:request', requestContext)

  const fail = async (failure: AuthFailure, upstream: unknown, detail: string): Promise<unknown> => {
    if (endpoint.bestEffort) {
      clearSessionToken(event, session.cookie, runtime.dev)
      clearRefreshToken(event, session, runtime.dev)
      logger.warn(`${endpoint.name}: ${detail}. The cookie was cleared anyway.`)
      setResponseStatus(event, 204)
      return null
    }

    await runtime.callHook('auth:error', {
      event,
      endpoint,
      status: failure.status,
      code: getAuthErrorCode(failure.body),
      upstream,
    }).catch(error => logger.error('An `auth:error` hook threw', error))

    const line = `${endpoint.method} ${endpoint.route} -> ${failure.status} (${endpoint.name})`
    if (failure.status >= 500) logger.error(`${line}: ${detail}`)
    else logger.debug(`${line}: ${detail}`)

    return respondWithFailure(event, failure)
  }

  const send = () => runtime.driver({
    event,
    path: `${config.upstream.prefix}${endpoint.path}`,
    method: endpoint.upstreamMethod,
    headers: requestContext.headers,
    body,
    query: endpoint.forwardQuery ? event.path.split('?')[1] ?? '' : '',
  }, runtime)

  let response
  try {
    response = await send()
    if (response.status === 401 && token && session.refresh && endpoint.session !== 'none' && endpoint.token !== 'clear') {
      const renewed = await freshSessionToken(event, runtime, true)
      if (renewed && renewed !== token) {
        token = renewed
        requestContext.headers[session.header] = buildSessionHeader(renewed, runtime)
        response = await send()
      }
    }
  }
  catch (error) {
    return fail(
      authFailure(502, AuthErrorCode.BadGateway),
      undefined,
      `the backend did not answer: ${error instanceof Error ? error.message : String(error)}`,
    )
  }

  if (response.status === 401 && token && endpoint.session !== 'none' && endpoint.token !== 'clear' && event.context.auth?.unreachable) {
    return fail(authFailure(502, AuthErrorCode.BadGateway), response.body, 'the session could not be renewed, its cookies are kept')
  }

  if (response.status >= 400) {
    if (response.status === 401 && endpoint.session !== 'none' && token) {
      clearSessionToken(event, session.cookie, runtime.dev)
      clearRefreshToken(event, session, runtime.dev)
    }
    return fail(failureFromUpstream(response.status, response.body, config.errors.upstream), response.body, `the backend answered ${response.status}`)
  }

  if (response.status === 202 && endpoint.token === 'set') {
    logger.debug(`${endpoint.method} ${endpoint.route} -> 202 (${endpoint.name}): a further step, no session yet`)
    setResponseStatus(event, 202)
    return response.body ?? null
  }

  if (endpoint.token === 'set') {
    const issued = readStringPointer(response.body, session.pointers.token)
    if (!issued) {
      return fail(
        authFailure(502, AuthErrorCode.InvalidResponse),
        response.body,
        `no token at \`session.pointers.token\` in the ${response.status} answer`,
      )
    }
    const options = { dev: runtime.dev, now: runtime.now(), logger }
    writeSessionToken(event, session, issued, expiryOf(response.body, issued, session, options.now), options)
    const refreshIssued = session.refresh ? readStringPointer(response.body, session.refresh.pointer) : undefined
    if (refreshIssued) writeRefreshToken(event, session, refreshIssued, options)
    else if (session.refresh) logger.warn(`${endpoint.name}: no refresh token at \`session.refresh.pointer\`, the session ends with the access token.`)
    event.context.auth = { ...event.context.auth, token: issued }
  }
  else if (endpoint.token === 'clear') {
    clearSessionToken(event, session.cookie, runtime.dev)
    clearRefreshToken(event, session, runtime.dev)
    event.context.auth = { ...event.context.auth, token: null }
  }

  let user: unknown = null
  if (endpoint.user === 'pointer') {
    user = readPointer(response.body, session.pointers.user) ?? null
    if (user === null) logger.warn(`${endpoint.name}: nothing at \`session.pointers.user\`, the page will ask \`me\` for the user instead.`)
  }
  else if (endpoint.user === 'body') {
    user = response.body ?? null
  }

  if (endpoint.user !== 'none') {
    const sessionContext: AuthSessionContext = { event, endpoint, user }
    await runtime.callHook('auth:session', sessionContext)
    user = sessionContext.user
  }

  logger.debug(`${endpoint.method} ${endpoint.route} -> ${response.status} (${endpoint.name}) in ${runtime.now() - started} ms`)

  if (user === null || user === undefined) {
    setResponseStatus(event, 204)
    return null
  }
  return user
}
