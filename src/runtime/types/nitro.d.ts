import type { AuthErrorContext, AuthRequestContext, AuthSessionContext } from '../server/core/context'

declare module 'nitropack/types' {
  interface NitroRuntimeHooks {
    'auth:request': (ctx: AuthRequestContext) => void | Promise<void>
    'auth:session': (ctx: AuthSessionContext) => void | Promise<void>
    'auth:error': (ctx: AuthErrorContext) => void | Promise<void>
  }
}

declare module 'nitropack' {
  interface NitroRuntimeHooks {
    'auth:request': (ctx: AuthRequestContext) => void | Promise<void>
    'auth:session': (ctx: AuthSessionContext) => void | Promise<void>
    'auth:error': (ctx: AuthErrorContext) => void | Promise<void>
  }
}

export {}
