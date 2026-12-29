import { fileURLToPath } from 'node:url'
import { fetch, setup } from '@nuxt/test-utils/e2e'
import { afterAll, describe, expect, it } from 'vitest'
import { json, startUpstream } from '../helpers/servers'

const backend = await startUpstream((req, res) => {
  if (req.url === '/v1/auth/me/') return json(res, 401, { error: { code: 'unauthorized', message: 'No.', details: {} } })
  json(res, 404, { detail: 'Not found.' })
})

afterAll(() => backend.close())

process.env.E2E_BACKEND = backend.url

await setup({
  rootDir: fileURLToPath(new URL('./fixtures/global', import.meta.url)),
  server: true,
  browser: false,
})

describe('global middleware', () => {
  it('guards a page that says nothing about auth', async () => {
    const response = await fetch('/', { redirect: 'manual' })

    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe('/login?redirect=/')
  })

  it('lets a guest open pages marked public or guest-only', async () => {
    expect((await fetch('/public', { redirect: 'manual' })).status).toBe(200)
    expect((await fetch('/login', { redirect: 'manual' })).status).toBe(200)
  })

  it('answers an unknown address with 404 instead of the login page', async () => {
    const response = await fetch('/no-such-page', { redirect: 'manual' })

    expect(response.status).toBe(404)
  })
})
