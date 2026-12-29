import { InvalidPointerError, parsePointer } from './pointer'
import {
  HTTP_METHODS,
  type HttpMethod,
  type PublicAuthConfig,
  type PublicEndpoint,
  type ResolvedAuthConfig,
  type ResolvedCookie,
  type ResolvedEndpoint,
  type ResolvedPointers,
  type ResolvedRefresh,
  type ResolvedSession,
  type ResolvedUpstream,
  type SameSite,
  type SessionRequirement,
  type TokenEffect,
  type UserSource,
  type UpstreamErrorMode,
} from './types'

export interface AuthCookieOptions {
  /**
   * Required. Two apps on one host share a cookie jar, and the port is not part of it:
   * a panel and a cabinet that pick the same name sign each other out.
   */
  name?: string
  path?: string
  domain?: string
  sameSite?: SameSite
  /** `'auto'` (the default) is `true` everywhere except `nuxt dev`. */
  secure?: boolean | 'auto'
  /** Upper bound in seconds on the lifetime the backend asked for. */
  maxAge?: number
  partitioned?: boolean
}

export interface AuthPointerOptions {
  /** Where the session token is in the login answer. `''` means the answer is the token. */
  token?: string
  /**
   * Where the expiry is, as a date or an epoch. `false` makes the cookie a session cookie,
   * and turns `expiresIn` and `jwt` off unless they are set.
   */
  expiresAt?: string | false
  /** Where the lifetime in seconds is, as OAuth 2 `expires_in`. `false` ignores it. */
  expiresIn?: string | false
  /** Where the user object is in the login answer. */
  user?: string
}

export interface AuthRefreshOptions {
  /** Path under `upstream.prefix`. */
  path?: string
  method?: HttpMethod
  /** Where the refresh token is in the login and refresh answers. */
  pointer?: string
  /** Body field the refresh token goes in. */
  field?: string
  /** Seconds before the expiry of the access token when it is refreshed. */
  leeway?: number
  /** Seconds a refresh may take before it counts as unanswered and the next request tries again. */
  timeout?: number
  /** Send the refresh token to logout, so the backend revokes it with the session. */
  logout?: boolean
  /**
   * Cookie of the refresh token. The name defaults to the session cookie name with
   * `_refresh`; `maxAge` (seconds, 30 days by default) is its lifetime when the backend
   * says nothing about it.
   */
  cookie?: Pick<AuthCookieOptions, 'name' | 'maxAge'>
}

export interface AuthSessionOptions {
  cookie?: AuthCookieOptions
  /** Header the token is sent upstream in. */
  header?: string
  /** Scheme in front of the token. `''` sends the bare token. */
  scheme?: string
  pointers?: AuthPointerOptions
  /**
   * Read the `exp` claim of a JWT when the answer has neither `expiresAt` nor `expiresIn`.
   * The token is not verified here, the backend does that; the claim only sets the cookie
   * and the moment of refresh. On by default.
   */
  jwt?: boolean
  /**
   * Keep a refresh token in its own `httpOnly` cookie and renew the access token on the
   * server before it expires, or once after a `401`. `true` takes the defaults, which fit
   * an OAuth 2 token answer: `/refresh/`, `/refresh_token`, field `refresh_token`.
   */
  refresh?: boolean | AuthRefreshOptions
}

export interface AuthEndpointOptions {
  /** Path under `upstream.prefix`. */
  path?: string
  /** Method used upstream. */
  method?: HttpMethod
  /** Route this app answers on. Relative names are mounted under `basePath`. */
  route?: string
  /** Method the route answers on. Defaults to `method`. */
  routeMethod?: HttpMethod
  session?: SessionRequirement
  token?: TokenEffect
  user?: UserSource
  /** Forward the request body upstream. Defaults to `true` for anything but `GET`. */
  body?: boolean
  /** Forward the query string upstream. */
  query?: boolean
  /** Answer 204 and clear the cookie even when the upstream call fails. */
  bestEffort?: boolean
}

export interface AuthUpstreamOptions {
  /** `bff` goes through `@anidzen/nuxt-bff`, `fetch` calls `baseURL` directly. */
  driver?: 'bff' | 'fetch'
  /** Upstream name for the `bff` driver. Leave empty when the BFF has one upstream. */
  name?: string
  /** `fetch` driver only. */
  baseURL?: string
  prefix?: string
  /** `fetch` driver only, in ms. The `bff` driver uses the upstream's own timeout. */
  timeout?: number
  /** Attach the session header to every other upstream request this app makes. */
  attach?: boolean
}

export interface AuthPagesOptions {
  login?: string
  home?: string
}

export interface AuthMiddlewareOptions {
  /** Guard every page, and let one opt out with `definePageMeta({ auth: false })`. */
  global?: boolean
  name?: string
  guestName?: string
}

export interface AuthErrorOptions {
  /**
   * What a backend `4xx` becomes. `envelope` (the default) passes one that is already an
   * envelope and replaces the rest with `auth_request_failed`; `passthrough` passes any JSON
   * body whole, for a backend with its own error format. Non-JSON bodies and every `5xx` are
   * replaced either way.
   */
  upstream?: UpstreamErrorMode
}

export interface AuthClientOptions {
  /** `ssr` probes the session while rendering, `lazy` waits for the first guard. */
  loadStrategy?: 'lazy' | 'ssr'
  /** Run redirects through `$localePath` when `@nuxtjs/i18n` provides it. */
  localize?: boolean
  /** Query parameter carrying where to return after signing in. */
  redirectQuery?: string
}

export interface AuthModuleOptions {
  basePath?: string
  upstream?: AuthUpstreamOptions
  session?: AuthSessionOptions
  /** `login`, `logout` and `me` are configured here too. `false` removes one. */
  endpoints?: Record<string, AuthEndpointOptions | string | false>
  errors?: AuthErrorOptions
  pages?: AuthPagesOptions
  middleware?: AuthMiddlewareOptions
  client?: false | AuthClientOptions
}

export class AuthConfigError extends Error {
  constructor(readonly issues: string[]) {
    super(`[@anidzen/nuxt-auth] Invalid configuration:\n${issues.map(issue => `  - ${issue}`).join('\n')}`)
    this.name = 'AuthConfigError'
  }
}

export interface NormalizedAuthOptions {
  config: ResolvedAuthConfig
  client: PublicAuthConfig | false
  middleware: { global: boolean, name: string, guestName: string }
  warnings: string[]
}

/**
 * Endpoints every backend with a token login has. They are options like any other: a name
 * given in `endpoints` is merged over the entry below, so moving `login` to `/sign-in/`
 * does not mean restating what login does.
 */
const CORE_ENDPOINTS: Record<string, AuthEndpointOptions> = {
  login: { path: '/login/', method: 'POST', session: 'none', token: 'set', user: 'pointer' },
  logout: { path: '/logout/', method: 'POST', session: 'optional', token: 'clear', user: 'none', bestEffort: true },
  me: { path: '/me/', method: 'GET', session: 'required', token: 'none', user: 'body' },
}

const COOKIE_NAME = /^[\w!#$%&'*+.^`|~-]+$/
const HEADER_NAME = /^[a-z0-9-]+$/i
const ENDPOINT_NAME = /^[a-z][a-z0-9-]*$/

function normalizeRoute(value: string): string {
  const withSlash = value.startsWith('/') ? value : `/${value}`
  return withSlash.replace(/\/+$/, '')
}

function normalizeMethod(value: string | undefined, fallback: HttpMethod, label: string, issues: string[]): HttpMethod {
  if (value === undefined) return fallback
  const upper = value.toUpperCase() as HttpMethod
  if (!(HTTP_METHODS as readonly string[]).includes(upper)) {
    issues.push(`\`${label}\` must be one of ${HTTP_METHODS.join(', ')}, got "${value}".`)
    return fallback
  }
  return upper
}

function normalizePointer(value: string, label: string, issues: string[]): string[] {
  try {
    return parsePointer(value)
  }
  catch (error) {
    issues.push(`\`${label}\`: ${error instanceof InvalidPointerError ? error.message : String(error)}`)
    return []
  }
}

export function normalizeAuthOptions(options: AuthModuleOptions): NormalizedAuthOptions {
  const issues: string[] = []
  const warnings: string[] = []

  const basePath = normalizeRoute(options.basePath ?? '/api/auth')
  if (!basePath) issues.push('`basePath` cannot be `/`: the module would answer every route in the app.')

  const upstream = normalizeUpstream(options.upstream ?? {}, issues, warnings)
  const session = normalizeSession(options.session ?? {}, issues, warnings)
  const endpoints = normalizeEndpoints(options.endpoints ?? {}, basePath, issues)

  const upstreamErrors = options.errors?.upstream ?? 'envelope'
  if (upstreamErrors !== 'envelope' && upstreamErrors !== 'passthrough') {
    issues.push(`\`errors.upstream\` must be "envelope" or "passthrough", got "${String(upstreamErrors)}".`)
  }

  if (issues.length) throw new AuthConfigError(issues)

  const pages = {
    login: normalizeRoute(options.pages?.login ?? '/login') || '/login',
    home: options.pages?.home ?? '/',
  }

  const client = options.client === false
    ? false
    : {
        basePath,
        endpoints: Object.fromEntries(
          Object.values(endpoints).map(endpoint => [endpoint.name, { route: endpoint.route, method: endpoint.method } satisfies PublicEndpoint]),
        ),
        pages,
        redirectQuery: options.client?.redirectQuery ?? 'redirect',
        loadStrategy: options.client?.loadStrategy ?? 'lazy',
        localize: options.client?.localize ?? true,
      }

  return {
    config: { basePath, upstream, session, endpoints, errors: { upstream: upstreamErrors } },
    client,
    middleware: {
      global: options.middleware?.global ?? false,
      name: options.middleware?.name ?? 'auth',
      guestName: options.middleware?.guestName ?? 'guest',
    },
    warnings,
  }
}

function normalizeUpstream(options: AuthUpstreamOptions, issues: string[], warnings: string[]): ResolvedUpstream {
  const driver = options.driver ?? 'bff'
  if (driver !== 'bff' && driver !== 'fetch') {
    issues.push(`\`upstream.driver\` must be "bff" or "fetch", got "${String(driver)}".`)
  }

  const baseURL = (options.baseURL ?? '').replace(/\/+$/, '')
  if (baseURL && !/^https?:\/\/[^/]/.test(baseURL)) {
    issues.push(`\`upstream.baseURL\` must be an absolute http(s) URL, got "${baseURL}".`)
  }
  if (driver === 'bff' && baseURL) {
    warnings.push('`upstream.baseURL` is ignored by the `bff` driver: the address belongs to the BFF upstream this module calls through.')
  }
  if (driver === 'fetch' && !baseURL) {
    warnings.push('`upstream.baseURL` is empty. Auth requests will fail with 502 until it is set at runtime (NUXT_AUTH_UPSTREAM_BASE_URL).')
  }
  if (driver === 'bff' && options.name && !/^[a-z][\w-]*$/i.test(options.name)) {
    issues.push(`\`upstream.name\` must name a BFF upstream, got "${options.name}".`)
  }

  const timeout = options.timeout ?? 15_000
  if (!Number.isInteger(timeout) || timeout <= 0) issues.push('`upstream.timeout` must be a positive integer (ms).')

  return {
    driver,
    name: options.name ?? '',
    baseURL,
    prefix: options.prefix === undefined ? '/auth' : normalizeRoute(options.prefix),
    timeout,
    attach: options.attach ?? true,
  }
}

function normalizeSession(options: AuthSessionOptions, issues: string[], warnings: string[]): ResolvedSession {
  const cookie = normalizeCookie(options.cookie ?? {}, issues, warnings)

  const header = (options.header ?? 'authorization').toLowerCase()
  if (!HEADER_NAME.test(header)) issues.push(`\`session.header\` must be a valid header name, got "${header}".`)

  const scheme = options.scheme ?? 'Bearer'
  if (/\s/.test(scheme)) issues.push('`session.scheme` cannot contain whitespace.')

  const pointerOptions = options.pointers ?? {}
  const pointers: ResolvedPointers = {
    token: normalizePointer(pointerOptions.token ?? '/token', 'session.pointers.token', issues),
    expiresAt: pointerOptions.expiresAt === false
      ? undefined
      : normalizePointer(pointerOptions.expiresAt ?? '/expires_at', 'session.pointers.expiresAt', issues),
    // `expiresAt: false` has always meant a cookie for the browser session; the newer
    // sources of an expiry stay off with it unless they are asked for by name.
    expiresIn: pointerOptions.expiresIn === false || (pointerOptions.expiresAt === false && pointerOptions.expiresIn === undefined)
      ? undefined
      : normalizePointer(pointerOptions.expiresIn ?? '/expires_in', 'session.pointers.expiresIn', issues),
    user: normalizePointer(pointerOptions.user ?? '/user', 'session.pointers.user', issues),
  }

  const refresh = options.refresh ? normalizeRefresh(options.refresh === true ? {} : options.refresh, cookie, issues) : undefined

  return { cookie, header, scheme, pointers, jwt: options.jwt ?? pointerOptions.expiresAt !== false, refresh }
}

function normalizeRefresh(options: AuthRefreshOptions, session: ResolvedCookie, issues: string[]): ResolvedRefresh {
  const path = options.path ?? '/refresh/'
  if (!path.startsWith('/')) issues.push(`\`session.refresh.path\` must start with "/", got "${path}".`)

  const field = options.field ?? 'refresh_token'
  if (!field) issues.push('`session.refresh.field` cannot be empty: the backend needs to find the refresh token.')

  const leeway = options.leeway ?? 60
  if (!Number.isInteger(leeway) || leeway < 0) issues.push('`session.refresh.leeway` must be a whole number of seconds, 0 or more.')

  const timeout = options.timeout ?? 10
  if (!(timeout > 0)) issues.push('`session.refresh.timeout` must be a number of seconds above 0.')

  const name = options.cookie?.name ?? (session.name ? `${session.name}_refresh` : '')
  if (name && !COOKIE_NAME.test(name)) issues.push(`\`session.refresh.cookie.name\` must be a cookie name, got "${name}".`)
  if (name && name === session.name) issues.push('`session.refresh.cookie.name` must differ from `session.cookie.name`: one cookie cannot hold both tokens.')

  const maxAge = options.cookie?.maxAge ?? 30 * 24 * 3600
  if (!Number.isInteger(maxAge) || maxAge <= 0) issues.push('`session.refresh.cookie.maxAge` must be a positive integer (seconds).')

  return {
    path,
    method: normalizeMethod(options.method, 'POST', 'session.refresh.method', issues),
    pointer: normalizePointer(options.pointer ?? '/refresh_token', 'session.refresh.pointer', issues),
    field,
    leeway,
    timeout,
    logout: options.logout ?? true,
    // The refresh token lives with the session cookie's attributes, so both leave together.
    cookie: { ...session, name, maxAge },
  }
}

function normalizeCookie(options: AuthCookieOptions, issues: string[], warnings: string[]): ResolvedCookie {
  const name = options.name ?? ''
  if (!name) {
    issues.push(
      '`session.cookie.name` is required. Cookies are shared by host and ignore the port, so two apps that keep the default name '
      + 'sign each other out on localhost and on one domain: name the cookie after the app, e.g. "acme_panel_session".',
    )
  }
  else if (!COOKIE_NAME.test(name)) {
    issues.push(`\`session.cookie.name\` must be a cookie name, got "${name}".`)
  }

  const path = normalizeRoute(options.path ?? '/') || '/'
  const sameSite = options.sameSite ?? 'lax'
  if (!['lax', 'strict', 'none'].includes(sameSite)) issues.push(`\`session.cookie.sameSite\` must be lax, strict or none, got "${sameSite}".`)

  let secure = options.secure ?? 'auto'
  let domain = options.domain

  /*
   * A `__Host-` cookie the browser refuses is worse than a wrong cookie: the login request
   * answers 200, nothing is stored, and the next page redirects back to the form with no
   * error anywhere. The prefix rules are checkable here, so they are checked here.
   */
  if (name.startsWith('__Host-')) {
    if (domain) {
      issues.push('`session.cookie.name` uses the `__Host-` prefix, which browsers only accept without a `domain`.')
      domain = undefined
    }
    if (path !== '/') issues.push('`session.cookie.name` uses the `__Host-` prefix, which browsers only accept with `path: "/"`.')
    if (secure === false) issues.push('`session.cookie.name` uses the `__Host-` prefix, which browsers only accept on a secure cookie.')
    secure = true
  }
  else if (name.startsWith('__Secure-')) {
    if (secure === false) issues.push('`session.cookie.name` uses the `__Secure-` prefix, which browsers only accept on a secure cookie.')
    secure = true
  }

  if (sameSite === 'none' && secure === false) {
    issues.push('`session.cookie.sameSite: "none"` needs `secure: true`, browsers drop the cookie otherwise.')
  }
  if (sameSite === 'none' && secure === 'auto') {
    warnings.push('`session.cookie.sameSite: "none"` is dropped by browsers over plain HTTP, so the session will not survive `nuxt dev`.')
  }

  const maxAge = options.maxAge
  if (maxAge !== undefined && (!Number.isInteger(maxAge) || maxAge <= 0)) {
    issues.push('`session.cookie.maxAge` must be a positive integer (seconds).')
  }

  return {
    name,
    path,
    domain,
    sameSite,
    secure,
    maxAge,
    partitioned: options.partitioned ?? false,
  }
}

function normalizeEndpoints(
  options: Record<string, AuthEndpointOptions | string | false>,
  basePath: string,
  issues: string[],
): Record<string, ResolvedEndpoint> {
  const names = [...new Set([...Object.keys(CORE_ENDPOINTS), ...Object.keys(options)])]
  const endpoints: Record<string, ResolvedEndpoint> = {}

  for (const name of names) {
    const given = options[name]
    if (given === false) continue

    if (!ENDPOINT_NAME.test(name)) {
      issues.push(`\`endpoints.${name}\` must be a lowercase name that reads as a path segment, e.g. "logout-all".`)
      continue
    }

    const merged: AuthEndpointOptions = {
      ...CORE_ENDPOINTS[name],
      ...(typeof given === 'string' ? { path: given } : given ?? {}),
    }
    const label = `endpoints.${name}`

    const path = merged.path ?? `/${name}/`
    if (!path.startsWith('/')) issues.push(`\`${label}.path\` must start with "/", got "${path}".`)

    const upstreamMethod = normalizeMethod(merged.method, 'POST', `${label}.method`, issues)
    const method = normalizeMethod(merged.routeMethod, upstreamMethod, `${label}.routeMethod`, issues)

    const session = merged.session ?? 'required'
    if (!['required', 'optional', 'none'].includes(session)) {
      issues.push(`\`${label}.session\` must be required, optional or none, got "${session}".`)
    }

    const token = merged.token ?? 'none'
    if (!['set', 'clear', 'none'].includes(token)) {
      issues.push(`\`${label}.token\` must be set, clear or none, got "${token}".`)
    }

    const user = merged.user ?? 'none'
    if (!['pointer', 'body', 'none'].includes(user)) {
      issues.push(`\`${label}.user\` must be pointer, body or none, got "${user}".`)
    }

    if (token === 'set' && user === 'body') {
      issues.push(`\`${label}\` cannot combine \`token: "set"\` with \`user: "body"\`: the whole answer, the token included, would reach the page. Use \`user: "pointer"\`.`)
    }

    endpoints[name] = {
      name,
      route: merged.route ? normalizeRoute(merged.route) : `${basePath}/${name}`,
      method,
      path,
      upstreamMethod,
      session,
      token,
      user,
      forwardBody: merged.body ?? upstreamMethod !== 'GET',
      forwardQuery: merged.query ?? false,
      bestEffort: merged.bestEffort ?? token === 'clear',
    }
  }

  if (!endpoints.me) {
    issues.push('`endpoints.me` cannot be removed: it is the only way the app finds out whether the cookie it holds still means anything.')
  }

  const seen = new Map<string, string>()
  for (const endpoint of Object.values(endpoints)) {
    const key = `${endpoint.method} ${endpoint.route}`
    const owner = seen.get(key)
    if (owner) issues.push(`Endpoints "${owner}" and "${endpoint.name}" both answer \`${key}\`.`)
    else seen.set(key, endpoint.name)
  }

  return endpoints
}
