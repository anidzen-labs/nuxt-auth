/**
 * `bffFetch` is auto-imported by `@anidzen/nuxt-bff` into the server bundle. The signature
 * is restated rather than imported, so an app on the `fetch` driver type-checks without
 * having the BFF installed at all.
 */
declare module '#imports' {
  export function bffFetch<T = unknown>(
    event: import('h3').H3Event,
    path: string,
    options?: {
      upstream?: string
      method?: string
      body?: unknown
      headers?: HeadersInit
      responseType?: 'json' | 'text' | 'raw'
    },
  ): Promise<T>
}
