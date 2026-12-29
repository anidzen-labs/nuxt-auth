import type { $Fetch } from 'nitropack/types'
import type { AuthClientErrorContext } from '../shared/types'

declare module '#app' {
  interface NuxtApp {
    /** `$fetch` bound to this module's endpoints, with the page request's cookies during SSR. */
    $auth: $Fetch
  }
  interface RuntimeNuxtHooks {
    'auth:error': (ctx: AuthClientErrorContext) => void | Promise<void>
  }
  interface PageMeta {
    /**
     * Read by the global guard: `false` leaves the page public, `'guest'` sends a signed-in
     * visitor home. Ignored when `middleware.global` is off.
     */
    auth?: boolean | 'guest'
  }
}

export {}
