import type { H3Event } from 'h3'
import { defineNitroPlugin } from 'nitropack/runtime'
import { freshSessionToken, isRefreshRequest } from '../core/refresh'
import { buildSessionHeader } from '../core/session'
import { useAuthRuntime } from '../nitro'

/** The part of `@anidzen/nuxt-bff`'s `bff:request` context this plugin uses. Restated so an
 * app that type-checks without the BFF installed still type-checks with it. */
interface BffRequestLike {
  event: H3Event
  upstream: { name: string }
  url: string | URL
  headers: Headers
}

interface HookableLike {
  hook: (name: string, callback: (ctx: BffRequestLike) => void | Promise<void>) => unknown
}

/**
 * Puts the session on every request the app sends to its backend through the BFF, so a page
 * fetching `/api/orders/` is authenticated without a single line about tokens in the page.
 *
 * Registered only when `upstream.driver` is `bff` and `upstream.attach` is on.
 */
export default defineNitroPlugin((nitroApp) => {
  (nitroApp.hooks as unknown as HookableLike).hook('bff:request', async (ctx) => {
    // This module's own endpoints decided their headers already, and for a login that
    // decision was "no session header at all".
    if (ctx.event.context.auth?.internal) return

    const runtime = useAuthRuntime(ctx.event)
    const { name, attach } = runtime.config.upstream
    if (!attach) return
    // With a name configured, only that upstream gets the token: a second backend in the
    // same app has no business receiving this one's session.
    if (name && ctx.upstream.name !== name) return

    // The refresh goes out on the same event: renewing for it would wait for itself. Told by
    // the URL rather than a flag on the event, other requests of the event run in parallel.
    if (isRefreshRequest(ctx.url, runtime.config)) return

    // Renewed here when it is about to expire, so the page never sees the 401 of a token
    // that died between two clicks.
    const token = await freshSessionToken(ctx.event, runtime)
    if (token) ctx.headers.set(runtime.config.session.header, buildSessionHeader(token, runtime))
  })
})
