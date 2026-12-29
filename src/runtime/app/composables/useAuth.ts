import { computed, type ComputedRef, type Ref } from 'vue'
import type { RouteLocationRaw, Router } from 'vue-router'
import { navigateTo, useNuxtApp, useRuntimeConfig, useState } from '#app'
import type { AuthUser } from '#auth'
import { isUnauthorized } from '../../shared/errors'
import { isLocalPath } from '../../shared/redirect'
import type { PublicAuthConfig, PublicEndpoint } from '../../shared/types'

export interface AuthLogoutOptions {
  redirect?: boolean | string
}

export interface AuthCallOptions {
  body?: Record<string, unknown> | BodyInit | null
  query?: Record<string, unknown>
  headers?: HeadersInit
}

export type AuthLoginResult<TUser, TStep = unknown>
  = | { user: TUser | null, step: null }
    | { user: null, step: TStep }

export interface AuthContext<TUser> {
  user: Ref<TUser | null>
  loggedIn: ComputedRef<boolean>
  ready: Ref<boolean>
  degraded: Ref<boolean>
  fetch: () => Promise<TUser | null>
  ensure: () => Promise<TUser | null>
  login: <TStep = unknown>(credentials: Record<string, unknown>, name?: string) => Promise<AuthLoginResult<TUser, TStep>>
  logout: (options?: AuthLogoutOptions) => Promise<void>
  call: <T = unknown>(name: string, options?: AuthCallOptions) => Promise<T>
  redirectTarget: ComputedRef<string>
  loginTo: (to?: string) => RouteLocationRaw
  redirectToLogin: (to?: string) => Promise<unknown>
}

export function useAuthConfig(): PublicAuthConfig {
  return useRuntimeConfig().public.auth as PublicAuthConfig
}

interface ProbeHolder {
  _authProbe?: Promise<unknown> | null
  $localePath?: (path: string) => string
}

export function useAuth<TUser = AuthUser>(): AuthContext<TUser> {
  const config = useAuthConfig()
  const nuxtApp = useNuxtApp()
  const client = () => nuxtApp.$auth

  const user = useState<TUser | null>('auth:user', () => null)
  const ready = useState<boolean>('auth:ready', () => false)
  const degraded = useState<boolean>('auth:degraded', () => false)

  function endpoint(name: string): PublicEndpoint {
    const found = config.endpoints[name]
    if (!found) {
      throw new Error(`[nuxt-auth] No endpoint named "${name}". Configured: ${Object.keys(config.endpoints).join(', ') || 'none'}.`)
    }
    return found
  }

  function localePath(path: string): string {
    const resolve = (nuxtApp as unknown as ProbeHolder).$localePath
    return config.localize && typeof resolve === 'function' ? resolve(path) : path
  }

  function currentRoute() {
    return (nuxtApp.$router as Router).currentRoute.value
  }

  async function load(): Promise<TUser | null> {
    const me = endpoint('me')
    try {
      const result = await client()<TUser | null>(me.route, { method: me.method })
      user.value = result ?? null
      degraded.value = false
    }
    catch (error) {
      if (isUnauthorized(error)) {
        user.value = null
        degraded.value = false
      }
      else {
        degraded.value = true
      }
    }
    ready.value = true
    return user.value
  }

  function probe(): Promise<TUser | null> {
    const holder = nuxtApp as unknown as ProbeHolder
    if (holder._authProbe) return holder._authProbe as Promise<TUser | null>

    const promise = load().finally(() => {
      holder._authProbe = null
    })
    holder._authProbe = promise
    return promise
  }

  async function ensure(): Promise<TUser | null> {
    if (!ready.value) await probe()
    return user.value
  }

  async function login<TStep = unknown>(credentials: Record<string, unknown>, name = 'login'): Promise<AuthLoginResult<TUser, TStep>> {
    const target = endpoint(name)
    const answer = await client().raw<TUser | TStep | null>(target.route, { method: target.method, body: credentials })

    if (answer.status === 202) return { user: null, step: (answer._data ?? null) as TStep }

    ready.value = true
    degraded.value = false

    const result = answer._data
    if (result && typeof result === 'object') user.value = result as TUser
    else await probe()

    return { user: user.value, step: null }
  }

  async function logout(options: AuthLogoutOptions = {}): Promise<void> {
    const target = config.endpoints.logout
    if (target) await client()(target.route, { method: target.method }).catch(() => null)

    user.value = null
    ready.value = true
    degraded.value = false

    if (!options.redirect) return
    const to = typeof options.redirect === 'string' ? options.redirect : config.pages.login
    await nuxtApp.runWithContext(() => navigateTo(localePath(to)))
  }

  function call<T = unknown>(name: string, options: AuthCallOptions = {}): Promise<T> {
    const target = endpoint(name)
    return client()<T>(target.route, { method: target.method, ...options })
  }

  function loginTo(to?: string): RouteLocationRaw {
    const target = to ?? currentRoute().fullPath
    return { path: localePath(config.pages.login), query: { [config.redirectQuery]: target } }
  }

  const redirectTarget = computed(() => {
    const target = currentRoute().query[config.redirectQuery]
    if (!isLocalPath(target)) return localePath(config.pages.home)
    return target
  })

  async function redirectToLogin(to?: string): Promise<unknown> {
    user.value = null
    ready.value = true

    const route = currentRoute()
    const location = loginTo(to ?? route.fullPath)
    if (route.path === (location as { path: string }).path) return undefined

    return Promise.resolve(nuxtApp.runWithContext(() => navigateTo(location))).catch(() => undefined)
  }

  return {
    user,
    loggedIn: computed(() => user.value !== null),
    ready,
    degraded,
    fetch: probe,
    ensure,
    login,
    logout,
    call,
    redirectTarget,
    loginTo,
    redirectToLogin,
  }
}
