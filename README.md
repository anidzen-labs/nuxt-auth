<div align="center">
  <img src="https://raw.githubusercontent.com/anidzen-labs/Design-assets/main/anidzen/TRANSPARENT_WHITE_RING.png" height="144px" alt="Anidzen Labs">
  <h1>
    @anidzen/nuxt-auth
  </h1>
</div>

<div align="center">

  <a href="https://github.com/anidzen-labs/nuxt-auth/actions/workflows/ci.yml">
    <img src="https://github.com/anidzen-labs/nuxt-auth/actions/workflows/ci.yml/badge.svg" alt="CI/CD"/>
  </a>
  <img src="https://img.shields.io/badge/Nuxt-4.2+-00DC82?style=flat-square&logo=nuxtdotjs&logoColor=white" alt="Nuxt 4.2+"/>
  <img src="https://img.shields.io/badge/License-AGPL--3.0-lightgrey?style=flat-square" alt="License"/>

</div>

<div align="center">
  <b>The backend's token stays on the server, the browser gets a cookie it cannot read.</b><br/>
  Nuxt module for session auth against a backend that issues tokens: login, logout, the current user, and the guards around them.
</div>

<div align="center">
  🇬🇧 English · <a href="README.ru.md">🇷🇺 Русский</a> · <a href="README.hy.md">🇦🇲 Հայերեն</a>
</div>

---

## Table of contents

- [Features](#features)
- [Why this exists](#why-this-exists)
- [Install](#install)
- [Configuration](#configuration)
- [Pages](#pages)
- [Server routes and hooks](#server-routes-and-hooks)
- [Errors](#errors)
- [What this deliberately doesn't do](#what-this-deliberately-doesnt-do)
- [Development](#development)

---

## Features

- Mounts `POST /api/auth/login`, `POST /api/auth/logout` and `GET /api/auth/me` against a backend that answers a login with a token. Paths, methods and the backend's own paths are configuration.
- Keeps the token in an `httpOnly`, `SameSite=Lax` cookie with the expiry the backend issued. No page script can read it, and nothing about it reaches the client bundle.
- JWT and refresh tokens: expiry from `expires_in` or the `exp` claim, a refresh token in its own `httpOnly` cookie, renewal on the server before expiry or once after a `401`, rotation, and one shared renewal for parallel requests.
- Puts the token on every other request the app sends to that backend, through `@anidzen/nuxt-bff`'s `bff:request` hook. A page fetching `/api/orders/` is authenticated without a line about tokens in the page.
- Reads the token, the expiry and the user from the login answer by JSON pointer, so `{ token, expires_at, seller }` and `{ data: { access } }` are both a configuration line.
- Passes a backend `4xx` through whole, so a login form can render the field errors it carries, and replaces every `5xx` body with a `502` a signed-out visitor is allowed to read.
- Clears the cookie when the backend rejects it, keeps it when the backend is merely unreachable, and tells pages apart through `degraded`.
- `useAuth()` with `user`, `loggedIn`, `ready`, `degraded`, `login`, `logout` and a session probe that runs once per request however many guards ask for it.
- `auth` and `guest` route middleware, or one global guard with `definePageMeta({ auth: false })` to opt a page out.
- Redirects carry the page someone was going to, and only a same-site path is honoured on the way back.
- Endpoints the app adds, like a password change that re-issues the token, are three lines of config and need no code.
- `auth:request`, `auth:session` and `auth:error` Nitro hooks, and `auth:error` on the Nuxt app.
- Works without `@anidzen/nuxt-bff` through a `fetch` driver, with the backend address set per environment through `NUXT_AUTH_UPSTREAM_BASE_URL`.

## Why this exists

Two apps in one group had the same three server routes, the same session composable and the
same cookie helper, copied file for file. The copies had already drifted: one cleared the
cookie on a `401` from `me` and the other did not, one told a gateway error apart from a dead
session and the other signed people out whenever the backend blinked. Both used the same
cookie name, which on `localhost` is one cookie, because cookies are shared by host and ignore
the port: signing into the panel signed you out of the cabinet.

The parts worth getting right are not the parts that look hard. Where the token lives, what a
`401` means as opposed to a `502`, what a backend `5xx` body is allowed to say to an anonymous
visitor, and how many times `me` is called when two guards and a layout all ask at once. This
module is those decisions, written once.

## Install

```bash
pnpm add @anidzen/nuxt-auth
```

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  modules: ['@anidzen/nuxt-bff', '@anidzen/nuxt-auth'],
  auth: {
    session: {
      cookie: { name: 'acme_cabinet_session' },
      pointers: { user: '/seller' },
    },
  },
})
```

`session.cookie.name` has no default on purpose. Two apps on one host share a cookie jar, and
the port is not part of it, so a default would make a panel and a cabinet sign each other out
in development and on one domain in production.

With this config `POST /api/auth/login` sends the body to `POST <backend>/auth/login/`, stores
`token` from the answer in the cookie and gives the page the `seller` object. `GET /api/auth/me`
sends the token back as `Authorization: Bearer <token>` and answers with whatever the backend
says the user is now.

## Configuration

A larger setup, with the backend reached directly and two endpoints the app added:

```ts
export default defineNuxtConfig({
  modules: ['@anidzen/nuxt-auth'],
  auth: {
    basePath: '/api/auth',
    upstream: {
      driver: 'fetch',
      baseURL: '', // NUXT_AUTH_UPSTREAM_BASE_URL
      prefix: '/api/v1/panel/auth',
    },
    session: {
      cookie: { name: '__Host-panel_session', sameSite: 'strict', maxAge: 60 * 60 * 12 },
      pointers: { token: '/token', expiresAt: '/expires_at', user: '/admin' },
    },
    endpoints: {
      'password': { path: '/password/', token: 'set' },
      'logout-all': { path: '/logout-all/', token: 'clear' },
    },
    pages: { login: '/login', home: '/' },
    middleware: { global: true },
  },
})
```

### Module options

| Option | Default | Notes |
|---|---|---|
| `basePath` | `'/api/auth'` | Where the endpoints are mounted in the app. |
| `upstream` | see below | How the module reaches the backend. |
| `session` | see below | Cookie, header and pointers. |
| `endpoints` | `login`, `logout`, `me` | Record of endpoints. A name that is not one of the three adds one; `false` removes one. |
| `pages.login` | `'/login'` | Where a guard sends a visitor with no session. |
| `pages.home` | `'/'` | Where a signed-in visitor goes instead of the login page. |
| `middleware.global` | `false` | Guard every page, and let one opt out with `definePageMeta`. |
| `middleware.name` | `'auth'` | Name of the "needs a session" middleware. |
| `middleware.guestName` | `'guest'` | Name of the "must not have one" middleware. |
| `errors.upstream` | `'envelope'` | What a backend `4xx` becomes, see [Errors](#errors). |
| `client` | `{ loadStrategy: 'lazy', localize: true, redirectQuery: 'redirect' }` | `false` mounts the endpoints and skips the composable, the plugin and the guards. |

`client.loadStrategy: 'ssr'` probes the session while the page renders, which a layout that
shows who is signed in on a public page needs. `localize` runs redirects through `$localePath`
when `@nuxtjs/i18n` provides it.

### Upstream options

| Option | Default | Notes |
|---|---|---|
| `driver` | `bff` when `@anidzen/nuxt-bff` is installed, else `fetch` | `bff` goes through the proxy, `fetch` calls `baseURL` directly. |
| `name` | `''` | Which BFF upstream to use. Empty when the BFF has one. |
| `baseURL` | `''` | `fetch` driver only. Absolute `http(s)` URL. |
| `prefix` | `'/auth'` | Put in front of every endpoint path. With the `bff` driver the BFF adds its own prefix in front of this one. |
| `timeout` | `15000` | `fetch` driver only, in ms. The `bff` driver uses the upstream's own timeout. |
| `attach` | `true` | Put the session header on every other request the app sends through the BFF. |

### Session options

| Option | Default | Notes |
|---|---|---|
| `cookie.name` | required | A `__Host-` or `__Secure-` prefix is checked against the rules browsers enforce. |
| `cookie.path` | `'/'` | |
| `cookie.domain` | none | |
| `cookie.sameSite` | `'lax'` | `'strict'` breaks a return from an external identity provider, `'none'` needs `secure`. |
| `cookie.secure` | `'auto'` | `true` everywhere except `nuxt dev`. |
| `cookie.maxAge` | none | Upper bound in seconds on the lifetime the backend asked for. |
| `cookie.partitioned` | `false` | For a cookie set inside a third-party frame. |
| `header` | `'authorization'` | Header the token goes upstream in. |
| `scheme` | `'Bearer'` | `''` sends the bare token. |
| `pointers.token` | `'/token'` | RFC 6901 pointer into the login answer. `''` means the answer is the token. |
| `pointers.expiresAt` | `'/expires_at'` | ISO string, epoch seconds or epoch milliseconds. `false` makes it a session cookie. |
| `pointers.user` | `'/user'` | Where the user object is in the login answer. |
| `pointers.expiresIn` | `'/expires_in'` | Seconds from now, as OAuth 2 `expires_in`. |
| `jwt` | `true` | Read `exp` of a JWT when the answer carries no expiry. |
| `refresh` | `false` | `true` or an object: keep a refresh token and renew on the server, see below. |

The cookie is always `httpOnly`, and that is not an option. A token the page's own JavaScript
can read is a token any script on the page can read, which is the one thing this module exists
to prevent.

### JWT and refresh tokens

A backend that answers in the OAuth 2 shape, `{ access_token, refresh_token, expires_in }`,
needs three lines:

```ts
session: {
  cookie: { name: 'desk_session' },
  pointers: { token: '/access_token' },
  refresh: true,
},
```

- The access token goes into the session cookie with its expiry from `expires_in`, or from the
  `exp` claim of the JWT when the answer has none. The claim is read, not verified: the backend
  checks the signature on every request.
- The refresh token goes into its own `httpOnly` cookie, `desk_session_refresh`, for 30 days or
  the `exp` of the refresh token. Pages never see either.
- Before any request to the backend, through the BFF or one of the endpoints, an access token
  that is missing or expires within `leeway` seconds is renewed on the server. A rotated refresh
  token replaces the old one.
- Parallel requests that carry the same refresh token share one renewal, and its result is
  reused for 10 seconds by requests that left the browser before the new cookies arrived. A
  backend that detects reuse of a rotated token therefore never sees one from this app.
- A `401` from an endpoint renews once and repeats the call. A refused refresh
  (`400`, `401`, `403`, `422`) ends the session and clears both cookies; any other error, as a
  `429` or an unreachable backend, keeps them and the next request tries again.
- Logout sends the refresh token in the body, so the backend revokes it with the session.

| Option | Default | Notes |
|---|---|---|
| `refresh.path` | `'/refresh/'` | Path under `upstream.prefix`. |
| `refresh.method` | `'POST'` | |
| `refresh.pointer` | `'/refresh_token'` | Where the refresh token is in the login and refresh answers. |
| `refresh.field` | `'refresh_token'` | Body field the refresh token is sent in. |
| `refresh.leeway` | `60` | Seconds before expiry when the access token is renewed. |
| `refresh.logout` | `true` | Send the refresh token to logout. |
| `refresh.cookie.name` | session name + `_refresh` | |
| `refresh.cookie.maxAge` | 30 days | Lifetime when the refresh token is not a JWT. |

Renewals are shared within one server process. Several instances behind a balancer each renew
on their own, which is safe with a backend that allows a short grace period for a rotated
token, or with sticky sessions.

`getFreshAuthToken(event)` gives a server route the renewed token; `setAuthToken(event, token,
expiresAt, refreshToken)` writes both cookies from tokens the app obtained itself.

### Endpoint options

An endpoint is four decisions: whether it needs the cookie, what its answer does to the cookie,
where the user is in its answer, and whether an upstream failure may stop it.

| Option | Default | Notes |
|---|---|---|
| `path` | `/<name>/` | Path under `upstream.prefix`. A bare string in place of the object sets this. |
| `method` | `POST` | Method used upstream. |
| `route` | `<basePath>/<name>` | Route the app answers on. |
| `routeMethod` | `method` | Method the route answers on. |
| `session` | `required` | `optional` sends the token when there is one, `none` never sends it. |
| `token` | `none` | `set` writes the cookie from the answer, `clear` deletes it. |
| `user` | `none` | `pointer` reads `pointers.user`, `body` takes the whole answer. |
| `body` | `true` for anything but `GET` | Forward the request body upstream. |
| `query` | `false` | Forward the query string upstream. |
| `bestEffort` | `true` when `token` is `clear` | Answer `204` and clear the cookie even when the backend fails. |

`login`, `logout` and `me` come configured; a name given in `endpoints` is merged over that, so
moving login to `/sign-in/` does not mean restating what login does. `me` cannot be removed: it
is the only way the app finds out whether the cookie it holds still means anything.

`bestEffort` is why logout works when the backend is down. Refusing to clear the cookie because
the revoke call failed leaves someone signed in who asked not to be.

The endpoints answer with `Cache-Control: no-store` and refuse a body over 1 MiB. `token: 'set'`
cannot be combined with `user: 'body'`, the token would reach the page. A refresh that could not
be made answers `502` and keeps the cookies. With the `fetch` driver a write posted by another
site (`Sec-Fetch-Site: cross-site`) is refused with `403`; with the `bff` driver that check belongs
to `bff.origins`.

### Environment variables

Nitro maps `runtimeConfig` keys to `NUXT_` variables in SNAKE_CASE, and the module stores its
config under `runtimeConfig.auth`. A variable overrides only a key that exists in the built
config, which is why the example above keeps `baseURL: ''` as a placeholder.

```bash
NUXT_AUTH_UPSTREAM_BASE_URL=http://api.internal:8000
NUXT_AUTH_SESSION_COOKIE_DOMAIN=.example.com
```

## Pages

`useAuth()` is the session, shared by every caller in one request:

```vue
<script setup lang="ts">
const { user, loggedIn, degraded, logout } = useAuth()
</script>

<template>
  <p v-if="degraded">
    The service is unreachable.
  </p>
  <button v-else-if="loggedIn" @click="logout({ redirect: true })">
    Sign out, {{ user?.email }}
  </button>
</template>
```

Type the user once and every `useAuth()` in the app follows:

```ts
// app/types/auth.d.ts
declare module '#auth' {
  interface AuthTypes {
    user: {
      id: number
      email: string
      status: 'pending' | 'active' | 'suspended'
    }
  }
}
```

A login page needs the form and nothing else. `redirectTarget` is where to land afterwards,
already checked: a `redirect` taken straight from the query string is an open redirect, and the
login page is exactly the one an attacker would point at.

```vue
<script setup lang="ts">
definePageMeta({ middleware: 'guest' })

const { login, redirectTarget } = useAuth()
const error = ref('')

async function submit(email: string, password: string) {
  try {
    const { step } = await login({ email, password })
    if (step) return askForTheCode(step)
    await navigateTo(redirectTarget.value)
  }
  catch (failure) {
    error.value = getAuthErrorCode(failure) === 'invalid_credentials' ? 'Wrong email or password.' : 'Sign in failed.'
  }
}
</script>
```

| Member | Type | Notes |
|---|---|---|
| `user` | `Ref<AuthUser \| null>` | Shared state, filled by the session probe. |
| `loggedIn` | `ComputedRef<boolean>` | |
| `ready` | `Ref<boolean>` | Whether the session has been probed at all. |
| `degraded` | `Ref<boolean>` | The backend could not be reached, so the answer is unknown. |
| `fetch()` | `Promise<AuthUser \| null>` | Probes. Concurrent callers share one request. |
| `ensure()` | `Promise<AuthUser \| null>` | Probes once per request, then answers from state. |
| `login(credentials, name?)` | `Promise<{ user, step }>` | A backend that answers `202` asks for a further step, a second factor: `step` holds its body and no session opens until a `token: 'set'` endpoint answers with a token. |
| `logout(options?)` | `Promise<void>` | `{ redirect: true }` also goes to the login page. |
| `call(name, options?)` | `Promise<T>` | Calls an endpoint the app added, by name. |
| `redirectTarget` | `ComputedRef<string>` | Where to land after signing in. |
| `loginTo(to?)` | `RouteLocationRaw` | The login route with `to` remembered. |
| `redirectToLogin(to?)` | `Promise<unknown>` | Forgets the user locally and goes there. |

`definePageMeta({ middleware: 'auth' })` guards a page, `'guest'` keeps a signed-in visitor off
the login page. With `middleware.global: true` every page is guarded and a page opts out with
`definePageMeta({ auth: false })` or asks for the guest rule with `auth: 'guest'`.

A guard that finds `degraded` set does not redirect. The login form talks to the same backend
and will fail too; the page renders its own error state instead.

The app's other HTTP client sees `401` as well, and the session it knew about is gone by then:

```ts
// app/plugins/api.ts
export default defineNuxtPlugin((nuxtApp) => {
  const { redirectToLogin } = useAuth()

  const api = $fetch.create({
    onResponseError({ response }) {
      if (response.status === 401) void redirectToLogin()
    },
  })

  return { provide: { api } }
})
```

Every failed call to this module's endpoints fires `auth:error` on the Nuxt app, with the
endpoint name, the status and the code from the envelope.

## Server routes and hooks

Auto-imported in `server/`: `getAuthToken(event)`, `requireAuthToken(event)`,
`getAuthHeaders(event)`, `setAuthToken(event, token, expiresAt?)`, `clearAuthToken(event)`,
`createAuthError(status, code, message?)`, and the error helpers below. By name: `import { setAuthToken } from '#auth-server'`.

```ts
// server/api/orders/export.get.ts
export default defineEventHandler(async (event) => {
  requireAuthToken(event)
  return bffFetch(event, '/orders/export/', { headers: getAuthHeaders(event) })
})
```

`getAuthHeaders` is only needed for a request the app builds itself in a way the BFF hook does
not cover. With the `bff` driver and `attach: true`, every `bffFetch` and every proxied request
already carries the session.

| Hook | Runs | Context you can change |
|---|---|---|
| `auth:request` | before the upstream call | `headers` |
| `auth:session` | after a successful answer that carries a user | `user` |
| `auth:error` | for every failure the browser is told about | nothing, for reporting |

`auth:session` is where a user object gets decorated with something the backend does not know,
and `auth:error` sees the upstream body that the browser never does:

```ts
// server/plugins/auth.ts
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('auth:session', (ctx) => {
    ctx.user = { ...(ctx.user as object), tenant: getRequestHost(ctx.event) }
  })

  nitroApp.hooks.hook('auth:error', ({ endpoint, status, upstream }) => {
    console.warn(`auth ${endpoint.name} -> ${status}`, upstream)
  })
})
```

## Errors

Every endpoint answers a failure with one shape, because the page that renders it cannot know
which half of the request broke:

```json
{ "error": { "code": "invalid_credentials", "message": "Wrong email or password.", "details": { "email": ["Unknown."] } } }
```

A backend `4xx` that already looks like this is passed through whole, status included: that is
the backend talking to the person who made the request. Anything else is the backend talking to
the server, and it is replaced.

A backend with its own error format sets `errors: { upstream: 'passthrough' }`. Then any `4xx`
with a JSON body reaches the page exactly as the backend wrote it, which matters when that body
carries more than a message: a challenge token for the second step of a login, a retry deadline.
The module's own failures keep the envelope, so an `auth_` code still tells them apart, and a
non-JSON `4xx` and every `5xx` are replaced in both modes. The `code` that `auth:error` receives
is `undefined` for a passed-through body without an envelope; read `upstream` there.

`getAuthErrorCode(error)`, `isAuthError(error, code?)`,
`isUnauthorized(error)` and `AuthErrorCode` are auto-imported on both sides.

| `error.code` | Status | When |
|---|---|---|
| `auth_no_session` | 401 | the request carried no session cookie |
| `auth_unauthorized` | 401 | the backend rejected the token, and the cookie was cleared |
| `auth_request_failed` | backend status | a backend `4xx` whose body is not an envelope (any `4xx` in `passthrough` mode that is not JSON) |
| `auth_invalid_response` | 502 | a successful login with no token at `pointers.token` |
| `auth_bad_gateway` | 502 | the backend answered `5xx`, timed out, or could not be reached |
| `auth_not_configured` | 500 | the `fetch` driver has no `baseURL` at runtime |

The codes carry an `auth_` prefix so a page can tell them from a code the backend produced.

## What this deliberately doesn't do

No HTTP client for the rest of the app. Requests to the backend are
[`@anidzen/nuxt-bff`](https://github.com/anidzen-labs/nuxt-bff)'s job, and this module's
whole client-side contribution to them is one header added on the server.

No encrypted cookie holding the session. The cookie holds one opaque string the backend issued,
so sealing it would add a key to manage and protect nothing: an attacker holding the cookie can
replay it either way. A user snapshot is not cached in it for the same reason expiry is not
trusted from it: a seller suspended a minute ago has to stop being signed in, and only the
backend knows that.

No password hashing, no OAuth provider handlers. This module holds
the session a backend issued; how that backend decides to issue one is its own business. An app
that gets a token some other way writes the cookie with `setAuthToken(event, token, expiresAt)`.

No CSRF token. The cookie is `SameSite=Lax`, which keeps it off cross-site `POST` requests, and
the module never reads the session from anywhere but the cookie. An app that needs `SameSite=None`
needs a CSRF token of its own.

## Development

```bash
pnpm install
pnpm run lint
pnpm run typecheck
pnpm run test        # unit, integration and e2e
pnpm run test:unit   # without the Nuxt build
pnpm run test:e2e    # builds tests/e2e/fixtures/basic
```

`src/runtime/shared/` has no Nuxt or h3 imports and is covered by `tests/unit/`.
`src/runtime/server/core/` is the endpoint machinery on plain h3, with the transport passed in
as a driver, so `tests/integration/` scripts a backend's answers instead of mocking a network.
`src/runtime/server/nitro.ts`, the handler and `src/runtime/app/` connect it to Nitro and Nuxt;
`tests/e2e/` builds a Nuxt app with the module and checks the cookie, the guards, the session
during SSR and the header the Nitro plugin attaches.

---

<div align="center">
  <sub>© 2024 - 2026 Anidzen Labs. Innovation through simplicity.</sub><br/>
  <sub>Built by <a href="https://vahe-sargsyan.com/">w33bvGL</a></sub>
</div>
