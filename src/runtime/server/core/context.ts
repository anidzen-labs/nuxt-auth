import type { H3Event } from 'h3'
import type { ResolvedAuthConfig, ResolvedEndpoint } from '../../shared/types'

export interface AuthDriverRequest {
  event: H3Event
  /** Path under the backend's auth prefix, already joined: `/auth/login/`. */
  path: string
  method: string
  headers: Record<string, string>
  body: unknown
  query: string
}

/**
 * A driver reports what the backend answered and throws only when there was no answer at
 * all. Status handling lives in one place that way, instead of being reconstructed from
 * whatever shape each transport throws.
 */
export interface AuthDriverResponse {
  status: number
  body: unknown
}

export type AuthDriver = (request: AuthDriverRequest, runtime: AuthRuntime) => Promise<AuthDriverResponse>

export interface AuthRequestContext {
  event: H3Event
  endpoint: ResolvedEndpoint
  /** Headers going upstream. Mutable: this is where an app adds its own. */
  headers: Record<string, string>
}

export interface AuthSessionContext {
  event: H3Event
  endpoint: ResolvedEndpoint
  /** The user as the backend returned it. Replace it to change what the page receives. */
  user: unknown
}

export interface AuthErrorContext {
  event: H3Event
  endpoint: ResolvedEndpoint
  status: number
  /**
   * The envelope code of what the page receives. `undefined` when `errors.upstream` is
   * `passthrough` and the backend's body carries no envelope: read `upstream` then.
   */
  code: string | undefined
  /** Whatever the backend answered, before it was masked. Never leaves the server. */
  upstream: unknown
}

export interface AuthServerHooks {
  'auth:request': (ctx: AuthRequestContext) => void | Promise<void>
  'auth:session': (ctx: AuthSessionContext) => void | Promise<void>
  'auth:error': (ctx: AuthErrorContext) => void | Promise<void>
}

export interface AuthLogger {
  debug: (message: string) => void
  warn: (message: string) => void
  error: (message: string, error?: unknown) => void
}

export interface AuthRuntime {
  config: ResolvedAuthConfig
  dev: boolean
  callHook: <Name extends keyof AuthServerHooks>(name: Name, ctx: Parameters<AuthServerHooks[Name]>[0]) => Promise<unknown>
  driver: AuthDriver
  logger: AuthLogger
  now: () => number
}

declare module 'h3' {
  interface H3EventContext {
    auth?: {
      /**
       * Set on the events this module's own endpoints run on. The Nitro plugin that adds
       * the session header to outgoing BFF requests skips them: those requests carry the
       * header the endpoint decided on, which for a login is none.
       */
      internal?: boolean
      token?: string | null
      unreachable?: boolean
    }
  }
}
