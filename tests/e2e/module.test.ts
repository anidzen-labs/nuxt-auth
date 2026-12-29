import { fileURLToPath } from 'node:url'
import { fetch, setup } from '@nuxt/test-utils/e2e'
import { afterAll, describe, expect, it } from 'vitest'
import { json, startUpstream } from '../helpers/servers'

const TOKEN = 'e2e-session-token'

function jwt(secondsLeft: number): string {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
  return `${part({ alg: 'HS256' })}.${part({ exp: Math.floor(Date.now() / 1000) + secondsLeft })}.signature`
}

const RENEWED = jwt(900)
const refreshes: string[] = []

const backend = await startUpstream((req, res) => {
  const auth = req.headers.authorization
  const signedIn = auth === `Bearer ${TOKEN}`

  if (req.url === '/v1/auth/login/') {
    const body = JSON.parse(req.body.toString() || '{}')
    return body.password === 'right'
      ? json(res, 200, { token: TOKEN, expires_at: '2030-01-01T00:00:00Z', account: { email: body.email } })
      : json(res, 401, { error: { code: 'invalid_credentials', message: 'Wrong email or password.', details: {} } })
  }
  if (req.url === '/v1/auth/me/') {
    return signedIn ? json(res, 200, { email: 'seller@example.com' }) : json(res, 401, { error: { code: 'unauthorized', message: 'No.', details: {} } })
  }
  if (req.url === '/v1/auth/logout/') return json(res, 204, null)
  if (req.url === '/v1/auth/refresh/') {
    const { refresh_token: token } = JSON.parse(req.body.toString())
    refreshes.push(token)
    if (token === 'limited') return json(res, 429, { detail: 'Too many requests.' })
    return json(res, 200, { token: RENEWED, refresh_token: `${token}-next`, expires_in: 900 })
  }
  if (req.url === '/v1/echo/') return json(res, 200, { authorization: auth ?? null })

  json(res, 404, { detail: 'Not found.' })
})

afterAll(() => backend.close())

process.env.E2E_BACKEND = backend.url

await setup({
  rootDir: fileURLToPath(new URL('./fixtures/basic', import.meta.url)),
  server: true,
  browser: false,
})

function cookie() {
  return { cookie: `e2e_session=${TOKEN}` }
}

describe('module in a built Nuxt app', () => {
  it('signs in, keeps the token in an httpOnly cookie and answers with the user', async () => {
    const response = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'seller@example.com', password: 'right' }),
    })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ email: 'seller@example.com' })

    const setCookie = response.headers.getSetCookie().find(value => value.startsWith('e2e_session='))!
    expect(setCookie).toContain(`e2e_session=${TOKEN}`)
    expect(setCookie).toContain('HttpOnly')
    expect(setCookie).toContain('SameSite=Lax')
  })

  it('hands a rejected login back with the backend own code, and sets no cookie', async () => {
    const response = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'seller@example.com', password: 'wrong' }),
    })

    expect(response.status).toBe(401)
    expect((await response.json()).error.code).toBe('invalid_credentials')
    expect(response.headers.getSetCookie()).toHaveLength(0)
  })

  it('answers me from the cookie and 401 without one', async () => {
    expect(await (await fetch('/api/auth/me', { headers: cookie() })).json()).toEqual({ email: 'seller@example.com' })
    expect((await fetch('/api/auth/me')).status).toBe(401)
  })

  it('sends a guest to the login page and remembers where they were going', async () => {
    const response = await fetch('/', { redirect: 'manual' })

    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe('/login?redirect=/')
  })

  it('renders the signed-in user during SSR, from the page request cookie', async () => {
    const html = await (await fetch('/', { headers: cookie() })).text()

    expect(html).toMatch(/<p id="user">\s*seller@example.com\s*<\/p>/)
    expect(html).toMatch(/<p id="logged-in">\s*true\s*<\/p>/)
    expect(html).toMatch(/<p id="page">\s*dashboard\s*<\/p>/)
  })

  it('sends a signed-in visitor away from the login page', async () => {
    const response = await fetch('/login', { headers: cookie(), redirect: 'manual' })

    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe('/')
  })

  it('attaches the session to an ordinary backend call and to the app own server routes', async () => {
    const result = await (await fetch('/api/probe', { headers: cookie() })).json()

    expect(result).toEqual({ token: TOKEN, upstream: { authorization: `Bearer ${TOKEN}` } })
    expect((await fetch('/api/probe')).status).toBe(401)
  })

  it('renews an expiring token during an ordinary backend call, without waiting for itself', async () => {
    const started = Date.now()
    const response = await fetch('/api/probe', { headers: { cookie: `e2e_session=${jwt(30)}; e2e_session_refresh=plain` } })

    expect((await response.json()).upstream).toEqual({ authorization: `Bearer ${RENEWED}` })
    expect(Date.now() - started).toBeLessThan(2_000)
    expect(response.headers.getSetCookie().some(value => value.startsWith('e2e_session_refresh=plain-next;'))).toBe(true)
    expect(refreshes.filter(token => token === 'plain')).toHaveLength(1)
  })

  it('puts the renewed token on every parallel call of one event', async () => {
    const response = await fetch('/api/parallel', { headers: { cookie: `e2e_session=${jwt(30)}; e2e_session_refresh=parallel` } })

    expect(await response.json()).toEqual(Array.from({ length: 3 }, () => ({ authorization: `Bearer ${RENEWED}` })))
    expect(refreshes.filter(token => token === 'parallel')).toHaveLength(1)
  })

  it('keeps the session when the backend limits the refresh', async () => {
    const token = jwt(30)
    const response = await fetch('/api/probe', { headers: { cookie: `e2e_session=${token}; e2e_session_refresh=limited` } })

    expect((await response.json()).upstream).toEqual({ authorization: `Bearer ${token}` })
    expect(response.headers.getSetCookie()).toHaveLength(0)
  })

  it('clears the cookie on logout', async () => {
    const response = await fetch('/api/auth/logout', { method: 'POST', headers: cookie() })

    expect(response.status).toBe(204)
    expect(response.headers.getSetCookie().some(value => value.startsWith('e2e_session=;'))).toBe(true)
  })

  it('mounts the endpoint the app added and nothing else', async () => {
    expect((await fetch('/api/auth/password', { method: 'POST' })).status).toBe(401)
    expect((await fetch('/api/auth/register', { method: 'POST' })).status).toBe(404)
  })
})
