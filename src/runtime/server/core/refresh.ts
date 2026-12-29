import type { H3Event } from 'h3'
import { readStringPointer } from '../../shared/pointer'
import { clearRefreshToken, clearSessionToken, expiryOf, jwtExpiry, readRefreshToken, readSessionToken, writeRefreshToken, writeSessionToken } from './cookie'
import type { ResolvedAuthConfig } from '../../shared/types'
import type { AuthRuntime } from './context'

interface Renewal {
  promise: Promise<Renewed | null>
  /** Until when a request still holding the old refresh token gets this result. */
  until: number
}

interface Renewed {
  token: string
  refresh: string
  expires: Date | undefined
}

/**
 * Renewals in flight and just finished, by the refresh token they used. A page that opens
 * with six parallel requests and an expired access token would otherwise send six refreshes
 * with one rotating refresh token: the first wins, the other five look like a stolen token
 * being reused, and a careful backend revokes the whole session. One renewal is shared, and
 * its result is kept a few seconds for requests that left the browser before the new
 * cookies arrived.
 */
const renewals = new Map<string, Renewal>()
const GRACE_MS = 10_000

/** Answers that judge the token itself. A 429, a 404 or a 5xx says nothing about it. */
const REFUSALS = new Set([400, 401, 403, 422])

/** Whether this upstream URL is the refresh call, which must never wait for a refresh. */
export function isRefreshRequest(url: string | URL, config: ResolvedAuthConfig): boolean {
  const { refresh } = config.session
  if (!refresh) return false
  const trim = (path: string) => path.replace(/\/+$/, '')
  return trim(new URL(url).pathname).endsWith(trim(`${config.upstream.prefix}${refresh.path}`))
}

/**
 * The access token of this request, renewed first when it is missing or about to expire and
 * a refresh token is there. Without refresh configured this is the cookie as it is.
 */
export async function freshSessionToken(event: H3Event, runtime: AuthRuntime, force = false): Promise<string | null> {
  const { session } = runtime.config
  const current = event.context.auth?.token !== undefined ? event.context.auth.token : readSessionToken(event, session.cookie)
  if (!session.refresh) {
    event.context.auth = { ...event.context.auth, token: current }
    return current
  }

  if (current && !force) {
    const expires = jwtExpiry(current)
    if (!expires || expires.getTime() - session.refresh.leeway * 1000 > runtime.now()) {
      event.context.auth = { ...event.context.auth, token: current }
      return current
    }
  }

  const refresh = readRefreshToken(event, session)
  if (!refresh) {
    event.context.auth = { ...event.context.auth, token: current }
    return current
  }

  const renewed = await renew(event, runtime, refresh)
  if (renewed === undefined) {
    // The backend could not be reached: keep what there is, the next request tries again.
    event.context.auth = { ...event.context.auth, token: current, unreachable: true }
    return current
  }
  if (renewed === null) {
    clearSessionToken(event, session.cookie, runtime.dev)
    clearRefreshToken(event, session, runtime.dev)
    event.context.auth = { ...event.context.auth, token: null }
    return null
  }

  const options = { dev: runtime.dev, now: runtime.now(), logger: runtime.logger }
  writeSessionToken(event, session, renewed.token, renewed.expires, options)
  writeRefreshToken(event, session, renewed.refresh, options)
  event.context.auth = { ...event.context.auth, token: renewed.token, unreachable: false }
  return renewed.token
}

/** `null` when the backend refused the refresh token, `undefined` when it did not answer. */
async function renew(event: H3Event, runtime: AuthRuntime, refresh: string): Promise<Renewed | null | undefined> {
  const now = runtime.now()
  for (const [key, entry] of renewals) {
    if (entry.until < now) renewals.delete(key)
  }

  const known = renewals.get(refresh)
  if (known) {
    return known.promise.catch(() => undefined)
  }

  const promise = withTimeout(call(event, runtime, refresh), runtime.config.session.refresh!.timeout * 1000)
  renewals.set(refresh, { promise, until: Number.POSITIVE_INFINITY })
  try {
    const result = await promise
    renewals.set(refresh, { promise, until: runtime.now() + GRACE_MS })
    return result
  }
  catch (error) {
    renewals.delete(refresh)
    runtime.logger.warn(`refresh: the backend did not answer: ${error instanceof Error ? error.message : String(error)}`)
    return undefined
  }
}

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer in ${ms} ms`)), ms)
  })
  return Promise.race([work, late]).finally(() => clearTimeout(timer))
}

async function call(event: H3Event, runtime: AuthRuntime, refresh: string): Promise<Renewed | null> {
  const { config, logger } = runtime
  const options = config.session.refresh!
  const response = await runtime.driver({
    event,
    path: `${config.upstream.prefix}${options.path}`,
    method: options.method,
    headers: { 'accept': 'application/json', 'content-type': 'application/json' },
    body: { [options.field]: refresh },
    query: '',
  }, runtime)

  if (response.status >= 400 && !REFUSALS.has(response.status)) {
    throw new Error(`the backend answered ${response.status}`)
  }
  if (response.status >= 400) {
    logger.debug(`refresh: the backend refused the refresh token (${response.status}), the session ends`)
    return null
  }

  const token = readStringPointer(response.body, config.session.pointers.token)
  if (!token) {
    throw new Error(`no token at \`session.pointers.token\` in the ${response.status} answer of refresh`)
  }
  return {
    token,
    // A backend that does not rotate keeps the refresh token it was given.
    refresh: readStringPointer(response.body, options.pointer) ?? refresh,
    expires: expiryOf(response.body, token, config.session, runtime.now()),
  }
}

/** For tests: forget renewals between cases. */
export function resetRenewals(): void {
  renewals.clear()
}
