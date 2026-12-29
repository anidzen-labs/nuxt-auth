import { createApp, eventHandler, setResponseStatus, toNodeListener } from 'h3'
import type { AuthDriver, AuthRuntime, AuthServerHooks } from '../../src/runtime/server/core/context'
import { runAuthEndpoint } from '../../src/runtime/server/core/session'
import { normalizeAuthOptions, type AuthModuleOptions } from '../../src/runtime/shared/config'
import { findEndpoint } from '../../src/runtime/shared/routes'
import { listen } from './servers'

export interface RecordedDriverCall {
  path: string
  method: string
  headers: Record<string, string>
  body: unknown
  query: string
}

export interface TestRuntime extends AuthRuntime {
  hooks: { [Name in keyof AuthServerHooks]: AuthServerHooks[Name][] }
  calls: RecordedDriverCall[]
  logs: { level: 'debug' | 'warn' | 'error', message: string }[]
}

/** A driver that answers from a script instead of over the network. */
export function scriptedDriver(answers: { status: number, body?: unknown }[] | ((call: RecordedDriverCall) => { status: number, body?: unknown })): AuthDriver {
  const queue = Array.isArray(answers) ? [...answers] : undefined
  return async (request) => {
    const call = { path: request.path, method: request.method, headers: request.headers, body: request.body, query: request.query }
    const answer = queue ? queue.shift() : (answers as (call: RecordedDriverCall) => { status: number, body?: unknown })(call)
    if (!answer) throw new Error(`No scripted answer left for ${call.method} ${call.path}`)
    return { status: answer.status, body: answer.body ?? null }
  }
}

export function createTestRuntime(options: AuthModuleOptions, overrides: Partial<AuthRuntime> = {}): TestRuntime {
  const { config } = normalizeAuthOptions(options)
  const hooks: TestRuntime['hooks'] = { 'auth:request': [], 'auth:session': [], 'auth:error': [] }
  const logs: TestRuntime['logs'] = []
  const calls: RecordedDriverCall[] = []

  const driver: AuthDriver = async (request, runtime) => {
    calls.push({ path: request.path, method: request.method, headers: { ...request.headers }, body: request.body, query: request.query })
    return (overrides.driver ?? scriptedDriver(() => ({ status: 200, body: null })))(request, runtime)
  }

  return {
    config,
    dev: false,
    hooks,
    calls,
    logs,
    async callHook(name, ctx) {
      for (const hook of hooks[name]) await (hook as (ctx: unknown) => unknown)(ctx)
    },
    logger: {
      debug: message => logs.push({ level: 'debug', message }),
      warn: message => logs.push({ level: 'warn', message }),
      error: message => logs.push({ level: 'error', message }),
    },
    now: Date.now,
    ...overrides,
    driver,
  }
}

/** The endpoints on a bare h3 app, mounted the way the Nitro handler mounts them. */
export async function startAuth(runtime: TestRuntime) {
  const app = createApp()
  app.use(eventHandler((event) => {
    const endpoint = findEndpoint(runtime.config.endpoints, event.path, event.method)
    if (!endpoint) {
      setResponseStatus(event, 404)
      return { error: { code: 'not_found', message: 'Not found.', details: {} } }
    }
    return runAuthEndpoint(event, endpoint, runtime)
  }))
  return listen(toNodeListener(app))
}

/** `Set-Cookie` values of one cookie, parsed into name, value and attributes. */
export function readSetCookie(response: Response, name: string) {
  const raw = response.headers.getSetCookie().find(cookie => cookie.startsWith(`${name}=`))
  if (!raw) return undefined

  const [pair, ...rest] = raw.split('; ')
  const attributes = Object.fromEntries(rest.map((part) => {
    const [key, value] = part.split('=')
    return [key!.toLowerCase(), value ?? true]
  }))
  return { value: decodeURIComponent(pair!.slice(name.length + 1)), attributes, raw }
}
