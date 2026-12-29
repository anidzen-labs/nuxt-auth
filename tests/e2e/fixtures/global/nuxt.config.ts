import auth from '../../../../src/module'

export default defineNuxtConfig({
  modules: [auth],
  devtools: { enabled: false },
  compatibilityDate: '2026-09-01',
  auth: {
    upstream: { driver: 'bff', name: 'api', prefix: '/v1/auth' },
    session: { cookie: { name: 'e2e_session' }, pointers: { user: '/account' } },
    client: { loadStrategy: 'ssr' },
    middleware: { global: true },
  },
})
