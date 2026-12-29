import { appendResponseHeader } from 'h3'
import { defineNuxtPlugin, useRequestEvent, useRequestHeaders, useRuntimeConfig } from '#app'
import { getAuthErrorCode } from '../../shared/errors'
import { isExternalUrl } from '../../shared/redirect'
import type { PublicAuthConfig } from '../../shared/types'
import { useAuth } from '../composables/useAuth'

export default defineNuxtPlugin({
  name: 'nuxt-auth',
  async setup(nuxtApp) {
    const config = useRuntimeConfig().public.auth as PublicAuthConfig

    const byRoute = new Map(Object.entries(config.endpoints).map(([name, endpoint]) => [endpoint.route, name]))

    /*
     * During SSR these requests are answered by this same server, so the cookie has to be
     * put back on by hand: the browser is not in the loop. `accept-language` goes with it,
     * because the backend writes its error messages in the language it is asked for.
     */
    const forwarded = import.meta.server ? useRequestHeaders(['cookie', 'accept-language']) : {}
    const event = import.meta.server ? useRequestEvent() : undefined

    const auth = $fetch.create({
      // An auth call is not idempotent and not worth repeating: a retried login is a second
      // hit on the backend's login throttle for the same person.
      retry: false,
      onRequest({ request, options }) {
        if (isExternalUrl(typeof request === 'string' ? request : request.url)) return
        for (const [name, value] of Object.entries(forwarded)) {
          if (value && !options.headers.has(name)) options.headers.set(name, value)
        }

        /*
         * Resolved per call, not once at setup. Plugins are installed in filename order, so
         * this one may well run before `@nuxtjs/i18n` has provided anything: a reference
         * captured here would stay undefined for the lifetime of the app and every login
         * error would come back in the default language.
         */
        const locale = (nuxtApp.$i18n as { locale?: { value?: string } } | undefined)?.locale?.value
        if (locale) options.headers.set('accept-language', locale)
      },
      onResponse({ request, response }) {
        if (!import.meta.server || !event || isExternalUrl(typeof request === 'string' ? request : request.url)) return
        const page = event as unknown as Parameters<typeof appendResponseHeader>[0]
        for (const cookie of response.headers.getSetCookie()) appendResponseHeader(page, 'set-cookie', cookie)
      },
      async onResponseError({ request, response }) {
        const url = typeof request === 'string' ? request : request.url
        await nuxtApp.callHook('auth:error', {
          endpoint: byRoute.get(new URL(url, 'http://localhost').pathname) ?? '',
          request,
          response,
          status: response.status,
          code: getAuthErrorCode({ data: response._data }),
        })
      },
    })

    nuxtApp.provide('auth', auth)

    // One probe while the page is being rendered, so a layout can show who is signed in
    // without every guarded route waiting for a second round trip on the client.
    if (config.loadStrategy === 'ssr' && import.meta.server) {
      await nuxtApp.runWithContext(() => useAuth().fetch())
    }
  },
})
