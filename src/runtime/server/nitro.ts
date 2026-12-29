import type { H3Event } from 'h3'
import { useNitroApp, useRuntimeConfig } from 'nitropack/runtime'
import { driver } from '#auth-driver'
import type { ResolvedAuthConfig } from '../shared/types'
import type { AuthRuntime, AuthServerHooks } from './core/context'
import { createAuthLogger } from './core/logger'

const logger = createAuthLogger(import.meta.dev)

export function useAuthConfig(event?: H3Event): ResolvedAuthConfig {
  return useRuntimeConfig(event).auth as ResolvedAuthConfig
}

export function useAuthRuntime(event?: H3Event): AuthRuntime {
  const config = useAuthConfig(event)
  const nitroApp = useNitroApp()
  const hooks = nitroApp.hooks as unknown as { callHook: (name: keyof AuthServerHooks, ctx: unknown) => Promise<unknown> }

  return {
    config,
    dev: import.meta.dev,
    callHook: (name, ctx) => hooks.callHook(name, ctx),
    driver,
    logger,
    now: Date.now,
  }
}
