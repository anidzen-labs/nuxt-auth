import type { AuthLogger } from './context'

export function createAuthLogger(dev: boolean, sink: Pick<Console, 'info' | 'warn' | 'error'> = console): AuthLogger {
  return {
    debug: message => dev && sink.info(`[nuxt-auth] ${message}`),
    warn: message => sink.warn(`[nuxt-auth] ${message}`),
    error: (message, error) => error === undefined
      ? sink.error(`[nuxt-auth] ${message}`)
      : sink.error(`[nuxt-auth] ${message}`, error instanceof Error ? error.message : error),
  }
}
