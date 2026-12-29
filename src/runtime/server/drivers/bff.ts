import { bffFetch } from '#imports'
import { readPayload } from '../core/payload'
import type { AuthDriver } from '../core/context'

/**
 * Goes out through `@anidzen/nuxt-bff`, so an auth call gets the same timeout, retry policy
 * and request id as every other call to that backend, and the backend sees the browser's
 * address rather than this server's. That last part is what keeps a login throttle counting
 * the right thing.
 *
 * `responseType: 'raw'` is deliberate: the BFF would otherwise throw on a 401 and mask the
 * body of a 500, and both are decisions this module has to make itself.
 */
export const driver: AuthDriver = async (request, runtime) => {
  const { name } = runtime.config.upstream

  const response = await bffFetch<Response>(request.event, request.query ? `${request.path}?${request.query}` : request.path, {
    upstream: name || undefined,
    method: request.method,
    body: request.body,
    headers: request.headers,
    responseType: 'raw',
  })

  return { status: response.status, body: await readPayload(response) }
}
