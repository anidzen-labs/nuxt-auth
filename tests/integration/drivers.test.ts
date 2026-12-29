import { afterAll, describe, expect, it } from 'vitest'
import { driver as bffDriver } from '../../src/runtime/server/drivers/bff'
import { driver as fetchDriver } from '../../src/runtime/server/drivers/fetch'
import type { AuthModuleOptions } from '../../src/runtime/shared/config'
import type { AuthDriverRequest, AuthRuntime } from '../../src/runtime/server/core/context'
import { createTestRuntime } from '../helpers/auth'
import { stubBffFetch } from '../helpers/imports'
import { json, startUpstream } from '../helpers/servers'

// Paths arrive at a driver already joined with `upstream.prefix`: the core does that, so a
// driver only ever adds the base address and the query string.
const backend = await startUpstream((req, res) => {
  if (req.url === '/auth/login/') return json(res, 200, { token: 'from-backend' })
  if (req.url === '/auth/me/?expand=1') return json(res, 200, { id: 7 })
  if (req.url === '/auth/broken/') {
    res.writeHead(502, { 'content-type': 'text/html' })
    res.end('<html>502 Bad Gateway</html>')
    return
  }
  json(res, 404, { detail: 'Not found.' })
})

afterAll(() => backend.close())

function request(overrides: Partial<AuthDriverRequest> = {}): AuthDriverRequest {
  return {
    event: {} as AuthDriverRequest['event'],
    path: '/auth/login/',
    method: 'POST',
    headers: { accept: 'application/json' },
    body: { email: 'seller@example.com' },
    query: '',
    ...overrides,
  }
}

function runtimeFor(options: Partial<AuthModuleOptions['upstream']>): AuthRuntime {
  return createTestRuntime({ session: { cookie: { name: 'app_session' } }, upstream: { prefix: '/api/v1/auth', ...options } })
}

describe('the fetch driver', () => {
  const runtime = runtimeFor({ driver: 'fetch', baseURL: backend.url })

  it('sends the body as JSON and reports the status instead of throwing', async () => {
    const response = await fetchDriver(request(), runtime)

    expect(response).toEqual({ status: 200, body: { token: 'from-backend' } })
    const received = backend.requests.at(-1)!
    expect(received.headers['content-type']).toBe('application/json')
    expect(JSON.parse(received.body.toString())).toEqual({ email: 'seller@example.com' })
  })

  it('appends the query string and hands back a body that is not JSON as text', async () => {
    expect(await fetchDriver(request({ path: '/auth/me/', method: 'GET', body: undefined, query: 'expand=1' }), runtime))
      .toEqual({ status: 200, body: { id: 7 } })

    expect(await fetchDriver(request({ path: '/auth/broken/' }), runtime))
      .toEqual({ status: 502, body: '<html>502 Bad Gateway</html>' })
  })

  it('refuses to run without an address rather than fetching a relative URL', async () => {
    await expect(fetchDriver(request(), runtimeFor({ driver: 'fetch' }))).rejects.toMatchObject({ statusCode: 500 })
  })
})

describe('the bff driver', () => {
  const runtime = runtimeFor({ driver: 'bff', name: 'api' })

  it('asks the BFF for the raw response, so this module decides what a 401 means', async () => {
    const seen: Record<string, unknown>[] = []
    stubBffFetch((_event, path, options) => {
      seen.push({ path, ...options })
      return Promise.resolve(new Response(JSON.stringify({ error: { code: 'invalid_credentials' } }), {
        status: 401,
        headers: { 'content-type': 'application/json' },
      }))
    })

    const response = await bffDriver(request({ query: 'next=1' }), runtime)

    expect(response).toEqual({ status: 401, body: { error: { code: 'invalid_credentials' } } })
    expect(seen[0]).toMatchObject({
      path: '/auth/login/?next=1',
      upstream: 'api',
      method: 'POST',
      responseType: 'raw',
      headers: { accept: 'application/json' },
    })
  })

  it('leaves the upstream unnamed when the BFF has a single one', async () => {
    const seen: Record<string, unknown>[] = []
    stubBffFetch((_event, _path, options) => {
      seen.push({ ...options })
      return Promise.resolve(new Response(null, { status: 204 }))
    })

    expect(await bffDriver(request(), runtimeFor({ driver: 'bff' }))).toEqual({ status: 204, body: null })
    expect(seen[0]!.upstream).toBeUndefined()
  })
})
