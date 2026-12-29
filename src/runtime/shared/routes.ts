import type { ResolvedEndpoint } from './types'

function normalize(path: string): string {
  const pathname = path.split('?')[0]!
  return pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
}

/**
 * One handler serves every endpoint, the way the BFF's one handler serves every upstream.
 * Method is part of the match so an app can mount two endpoints on one route, e.g. a `GET`
 * and a `DELETE` on `/api/auth/session`.
 */
export function findEndpoint(
  endpoints: Record<string, ResolvedEndpoint>,
  path: string,
  method: string,
): ResolvedEndpoint | undefined {
  const pathname = normalize(path)
  const wanted = method.toUpperCase()
  return Object.values(endpoints).find(endpoint => endpoint.route === pathname && endpoint.method === wanted)
}
