import type { RouteLocationNormalized } from 'vue-router'
import { navigateTo, useNuxtApp } from '#app'
import { useAuth } from './composables/useAuth'

/*
 * Both guards probe the session before they decide, and on the server the Nuxt context is
 * gone after that `await`: `navigateTo` looks the instance up again and throws NUXT_E1001.
 * Hence `runWithContext` around every navigation here, and nowhere else.
 */

export async function requireSession(to: RouteLocationNormalized) {
  const nuxtApp = useNuxtApp()
  const { ensure, degraded, loginTo } = useAuth()

  if (await ensure()) return

  /*
   * The backend was unreachable rather than the session being gone. Sending someone to the
   * login form here is a lie: that form talks to the same backend and will fail too. Let
   * the page render its own error state instead.
   */
  if (degraded.value) return

  return nuxtApp.runWithContext(() => navigateTo(loginTo(to.fullPath)))
}

export async function requireGuest() {
  const nuxtApp = useNuxtApp()
  const { ensure, redirectTarget } = useAuth()

  if (!await ensure()) return

  return nuxtApp.runWithContext(() => navigateTo(redirectTarget.value))
}
