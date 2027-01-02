import { requireAuthToken } from '#auth-server'

/** Proves two things at once: the session header the Nitro plugin attaches to an ordinary
 * backend call, and the token `requireAuthToken` hands a route that asks for it. */
export default defineEventHandler(async (event) => {
  const token = requireAuthToken(event)
  const response = await bffFetch(event, '/v1/echo/')

  return { token, upstream: await response.json() }
})
