import type { H3Event } from 'h3'

interface BffFetchOptions {
  upstream?: string
  method?: string
  body?: unknown
  headers?: Record<string, string>
  responseType?: string
}

/**
 * What `@anidzen/nuxt-bff` auto-imports under this name, cut down to what the auth driver
 * uses: it fires `bff:request` so the module's Nitro plugin has a hook to attach the session
 * to, and answers with the raw `Response`.
 */
export async function bffFetch(event: H3Event, path: string, options: BffFetchOptions = {}) {
  const headers = new Headers(options.headers)
  const url = `${process.env.E2E_BACKEND}${path}`
  await useNitroApp().hooks.callHook('bff:request', { event, upstream: { name: options.upstream ?? 'api' }, url, headers })

  const hasBody = options.body !== undefined && options.body !== null
  if (hasBody) headers.set('content-type', 'application/json')

  return fetch(url, {
    method: options.method ?? 'GET',
    headers,
    body: hasBody ? JSON.stringify(options.body) : undefined,
  })
}
