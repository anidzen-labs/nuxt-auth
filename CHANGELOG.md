# Changelog

All notable changes to this project are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

## [2.2.0] - 2027-01-02

### Added

- `#auth-server`: the server utilities by name, `import { setAuthToken } from '#auth-server'`, typed in every part of the app, tests of server files included.

### Fixed

- The package no longer declares `#imports` in its types. Where it was installed through a symbolic link, that declaration replaced the one of the app, and `defineEventHandler` or `createError` from `#imports` failed with TS2305.
- `vue` and `vue-router` are named as peers, the package imports their types.

## [2.1.0] - 2026-12-29

### Security

- The address to return to after signing in refuses `/\evil.example` and control characters, which browsers read as another site.
- The endpoints answer with `Cache-Control: no-store`, refuse a body over 1 MiB, and with the `fetch` driver refuse a write of another site.
- `token: 'set'` with `user: 'body'` stops the build: the token would reach the page.
- The page's cookie is no longer added to a `$auth` call to another host during SSR.

### Fixed

- A refresh that failed for a while signed the person out: the `401` of the old access token cleared both cookies. It answers `502` and keeps them.
- The `fetch` driver forwards `Accept-Language`.

### Changed

- Needs Node 22 or newer. Built against Nuxt 4.7.

## [2.0.2] - 2026-12-01

### Fixed

- A renewal started by an ordinary call through the BFF waited for itself: the refresh request ran the same `bff:request` hook. After `session.refresh.timeout` the refresh went out with nobody waiting, its new tokens were lost, the next request replayed the old refresh token and the backend revoked the session. The refresh request now goes out without renewing.
- Only `400`, `401`, `403` and `422` of the refresh end the session. Any other answer, as a `429` of a rate limit, keeps the cookies and the next request tries again.

## [2.0.1] - 2026-11-30

### Fixed

- A refresh that never answered held every later request of the session forever: they all waited on the same renewal. A refresh now gives up after `session.refresh.timeout` seconds (10 by default), the request keeps its token and the next one tries again.

## [2.0.0] - 2026-11-14

### Changed

- `login()` answers `{ user, step }`. A backend that answers the login with `202` asks for a further step, such as a second factor: the body reaches the page as `step`, no cookie is written, and the session opens when the endpoint that takes the code (`token: 'set'`) answers with a token. Before, a `202` without a token was a broken answer (`502 auth_invalid_response`), and an app had to write its own login route around it.
- `login(credentials, name)` signs in through another configured endpoint, as a sign in by code.

## [1.2.0] - 2026-11-06

### Added

- JWT and refresh tokens. `session.refresh` keeps a refresh token in its own `httpOnly`
  cookie and renews the access token on the server before it expires, or once after a `401`
  of an endpoint, with rotation. Parallel requests with one refresh token share one renewal,
  and its result serves requests already in flight for 10 seconds, so a backend that detects
  reuse of a rotated token never sees one. A refused refresh ends the session, an unreachable
  backend keeps it. Logout sends the refresh token so the backend revokes it.
- `session.pointers.expiresIn` reads a lifetime in seconds, as OAuth 2 `expires_in`, and
  `session.jwt` (on by default) reads `exp` of a JWT when the answer has no expiry.
- `getFreshAuthToken(event)` for server routes, and a fourth `refreshToken` argument of
  `setAuthToken()`.

### Changed

- A login answer with `expires_in` or a JWT without `expires_at` used to give a cookie for the
  browser session; the cookie now lives as long as the token. `pointers.expiresAt: false`
  keeps the old behaviour and turns both new sources off.

### Fixed

- The global middleware no longer sends a guest from an address with no page to the login
  form: nothing is there to protect, so Nuxt answers `404` as it should.
- Tests that wrote a token expiring on 2026-10-01 began to fail once the date passed: the
  expiry is in 2099 now.

## [1.1.0] - 2026-09-28

### Added

- `errors.upstream: 'passthrough'` hands a backend `4xx` with a JSON body to the page as the
  backend wrote it. A backend with its own error format no longer loses what its errors carry
  beyond a message, such as the challenge token of a second login step, to
  `auth_request_failed`. The default stays `'envelope'`; non-JSON `4xx` bodies and every
  `5xx` are replaced in both modes.

### Changed

- `code` in the `auth:error` Nitro hook is `string | undefined`: a passed-through body may carry
  no envelope. It is read from the body the page receives.

### Fixed

- A test pinned to a backend expiry of 2026-09-25 read the real clock and failed once that
  date passed; it now runs on a fixed clock like its neighbours.

## [1.0.0] - 2026-09-18

### Added

- Session auth against a backend that answers a login with a token: `POST /api/auth/login`,
  `POST /api/auth/logout` and `GET /api/auth/me`, with the token kept in an `httpOnly` cookie
  and sent upstream as `Authorization: Bearer <token>`.
- `session.cookie.name` is required. Two apps on one host share a cookie jar and the port is
  not part of it, so a shared default signs one app out of the other. `__Host-` and `__Secure-`
  prefixes are checked against the rules browsers enforce, since a cookie the browser silently
  refuses looks exactly like a login that worked.
- JSON pointers for the token, the expiry and the user in the login answer, so a backend that
  wraps its payload differently is a configuration line rather than a fork.
- Endpoints beyond the three: a name in `endpoints` adds one, with flags for whether it needs
  the cookie, what its answer does to the cookie and where the user is in it. A password change
  that re-issues the token needs no code.
- `useAuth()` with `user`, `loggedIn`, `ready`, `degraded`, `login`, `logout`, `call`,
  `redirectTarget` and `redirectToLogin`, and a session probe shared by every caller in one
  request.
- `auth` and `guest` route middleware, plus an opt-out global guard through
  `middleware.global` and `definePageMeta({ auth: false })`.
- Two transports: `bff` through `@anidzen/nuxt-bff`, picked automatically when that module is
  installed, and `fetch` straight to `upstream.baseURL`.
- A Nitro plugin that attaches the session to every other request the app sends through the
  BFF, and the server utils `getAuthToken`, `requireAuthToken`, `getAuthHeaders`,
  `setAuthToken` and `clearAuthToken`.
- `auth:request`, `auth:session` and `auth:error` Nitro hooks, and `auth:error` on the Nuxt app.
- One error envelope for every failure: a backend `4xx` passes through whole, everything else
  is replaced with a code a signed-out visitor is allowed to read.
