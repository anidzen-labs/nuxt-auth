import auth from '../../../../src/module'

export default defineNuxtConfig({
  modules: [auth],
  devtools: { enabled: false },
  compatibilityDate: '2026-09-01',
  auth: {
    // `bff` without the BFF installed: `#imports` resolves to this app's own `server/utils`,
    // which is what lets the driver be exercised here without the package.
    upstream: { driver: 'bff', name: 'api', prefix: '/v1/auth' },
    session: { cookie: { name: 'e2e_session' }, pointers: { user: '/account' }, refresh: { timeout: 3 } },
    endpoints: { password: { path: '/password/', token: 'set' } },
    client: { loadStrategy: 'ssr' },
  },
})
