import { defineNuxtRouteMiddleware } from '#app'
import { requireGuest, requireSession } from '../guards'

/**
 * Registered only when `middleware.global` is on. Every page needs a session unless its
 * `definePageMeta` says otherwise, so a page added later is guarded by default and forgetting
 * the middleware line cannot quietly publish it.
 */
export default defineNuxtRouteMiddleware((to) => {
  const meta = to.meta.auth

  if (to.matched.length === 0) return
  if (meta === false) return
  if (meta === 'guest') return requireGuest()
  return requireSession(to)
})
