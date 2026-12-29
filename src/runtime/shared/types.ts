export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const
export type HttpMethod = typeof HTTP_METHODS[number]

/** Whether an endpoint needs the session cookie, tolerates it, or must go out without it. */
export type SessionRequirement = 'required' | 'optional' | 'none'

/** What a successful answer does to the cookie. */
export type TokenEffect = 'set' | 'clear' | 'none'

/** Where the user object is in a successful answer. */
export type UserSource = 'pointer' | 'body' | 'none'

export type SameSite = 'lax' | 'strict' | 'none'

export interface ResolvedCookie {
  name: string
  path: string
  domain: string | undefined
  sameSite: SameSite
  /** `'auto'` resolves to `!import.meta.dev` at request time, so one build serves both. */
  secure: boolean | 'auto'
  /** Upper bound in seconds on the lifetime the backend asked for. */
  maxAge: number | undefined
  partitioned: boolean
}

export interface ResolvedPointers {
  token: string[]
  expiresAt: string[] | undefined
  /** Seconds from now, as OAuth 2 `expires_in`. */
  expiresIn: string[] | undefined
  user: string[]
}

export interface ResolvedRefresh {
  /** Path under the upstream prefix, e.g. `/refresh/`. */
  path: string
  method: HttpMethod
  /** Where the refresh token is in the login and refresh answers. */
  pointer: string[]
  /** Body field the refresh token is sent in, to refresh and to log out. */
  field: string
  /** Refresh this many seconds before the access token expires. */
  leeway: number
  /** Seconds a refresh may take before it counts as unanswered. */
  timeout: number
  /** Send the refresh token to the logout endpoint, so the backend can revoke it. */
  logout: boolean
  cookie: ResolvedCookie
}

export interface ResolvedSession {
  cookie: ResolvedCookie
  header: string
  scheme: string
  pointers: ResolvedPointers
  /** Read `exp` of a JWT when the answer carries no expiry of its own. */
  jwt: boolean
  refresh: ResolvedRefresh | undefined
}

export interface ResolvedEndpoint {
  name: string
  /** Route this app answers on, e.g. `/api/auth/login`. */
  route: string
  method: HttpMethod
  /** Path appended to the upstream prefix, e.g. `/login/`. */
  path: string
  upstreamMethod: HttpMethod
  session: SessionRequirement
  token: TokenEffect
  user: UserSource
  forwardBody: boolean
  forwardQuery: boolean
  /** An upstream failure still clears the cookie and answers 204. Logout only. */
  bestEffort: boolean
}

export interface ResolvedUpstream {
  driver: 'bff' | 'fetch'
  /** Upstream name for the `bff` driver. Empty when the BFF has a single upstream. */
  name: string
  baseURL: string
  prefix: string
  timeout: number
  /** Attach the session header to every other request the BFF sends for this app. */
  attach: boolean
}

export interface ResolvedAuthConfig {
  basePath: string
  upstream: ResolvedUpstream
  session: ResolvedSession
  endpoints: Record<string, ResolvedEndpoint>
  errors: ResolvedErrors
}

/**
 * What a backend `4xx` becomes on the way to the page. `envelope` keeps one shape for every
 * failure; `passthrough` hands a JSON body over as the backend wrote it, for a backend whose
 * errors carry more than a code and a message (a challenge token, a retry deadline).
 */
export type UpstreamErrorMode = 'envelope' | 'passthrough'

export interface ResolvedErrors {
  upstream: UpstreamErrorMode
}

export interface PublicEndpoint {
  route: string
  method: HttpMethod
}

export interface PublicAuthConfig {
  basePath: string
  endpoints: Record<string, PublicEndpoint>
  pages: { login: string, home: string }
  redirectQuery: string
  loadStrategy: 'lazy' | 'ssr'
  localize: boolean
}

export interface AuthClientErrorContext {
  /** Endpoint name, e.g. `login`. */
  endpoint: string
  request: RequestInfo
  response: Response
  status: number
  /** Code from the error envelope, backend or module. */
  code: string | undefined
}
