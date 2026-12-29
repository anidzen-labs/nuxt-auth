import { createError, defineEventHandler } from 'h3'
import { findEndpoint } from '../../shared/routes'
import { runAuthEndpoint } from '../core/session'
import { useAuthRuntime } from '../nitro'

export default defineEventHandler((event) => {
  const runtime = useAuthRuntime(event)
  const endpoint = findEndpoint(runtime.config.endpoints, event.path, event.method)

  if (!endpoint) {
    throw createError({ statusCode: 404, statusMessage: 'Not Found', message: 'Not found.' })
  }

  return runAuthEndpoint(event, endpoint, runtime)
})
