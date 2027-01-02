import {
  addImports,
  addPlugin,
  addRouteMiddleware,
  addServerHandler,
  addServerImports,
  addServerPlugin,
  addTypeTemplate,
  createResolver,
  defineNuxtModule,
  hasNuxtModule,
  useLogger,
} from '@nuxt/kit'
import type { NuxtModule } from '@nuxt/schema'
import { createDefu } from 'defu'
import { normalizeAuthOptions, type AuthModuleOptions } from './runtime/shared/config'
import type { HttpMethod } from './runtime/shared/types'

export type {
  AuthClientOptions,
  AuthCookieOptions,
  AuthEndpointOptions,
  AuthErrorOptions,
  AuthMiddlewareOptions,
  AuthModuleOptions,
  AuthPagesOptions,
  AuthPointerOptions,
  AuthSessionOptions,
  AuthUpstreamOptions,
} from './runtime/shared/config'
export type {
  AuthDriver,
  AuthDriverRequest,
  AuthDriverResponse,
  AuthErrorContext,
  AuthRequestContext,
  AuthServerHooks,
  AuthSessionContext,
} from './runtime/server/core/context'
export type { AuthClientErrorContext, HttpMethod, ResolvedEndpoint, UpstreamErrorMode } from './runtime/shared/types'
export { AuthErrorCode, type AuthErrorEnvelope } from './runtime/shared/errors'

export type ModuleOptions = AuthModuleOptions

/** Arrays in a later layer replace the earlier one instead of concatenating, so overriding
 * a list in `nuxt.config` means what it looks like it means. */
const mergeConfig = createDefu((target, key, value) => {
  if (Array.isArray(target[key]) || Array.isArray(value)) {
    if (target[key] === undefined) target[key] = value
    return true
  }
  return false
})

const ERROR_UTILS = ['AuthErrorCode', 'getAuthErrorCode', 'isAuthError', 'isUnauthorized']

const auth: NuxtModule<ModuleOptions, { basePath: string }, true> = defineNuxtModule<ModuleOptions>().with({
  meta: {
    name: '@anidzen/nuxt-auth',
    configKey: 'auth',
    compatibility: { nuxt: '>=4.2.0' },
  },
  defaults: {
    basePath: '/api/auth',
  },
  setup(options, nuxt) {
    const resolver = createResolver(import.meta.url)
    const logger = useLogger('@anidzen/nuxt-auth')

    // An app that already proxies through the BFF should go out the same way for auth, and
    // one that does not cannot resolve the BFF's auto-import at all. Neither is a choice
    // worth making twice, so the default follows what is installed.
    const driver = options.upstream?.driver ?? (hasNuxtModule('@anidzen/nuxt-bff', nuxt) ? 'bff' : 'fetch')

    const { config, client, middleware, warnings } = normalizeAuthOptions({
      ...options,
      upstream: { ...options.upstream, driver },
    })
    for (const warning of warnings) logger.warn(warning)

    const runtimeConfig = nuxt.options.runtimeConfig as Record<string, unknown> & { public: Record<string, unknown> }
    runtimeConfig.auth = mergeConfig((runtimeConfig.auth ?? {}) as object, config)
    if (client) {
      runtimeConfig.public.auth = mergeConfig((runtimeConfig.public.auth ?? {}) as object, client)
    }

    nuxt.options.build.transpile.push(resolver.resolve('./runtime'))

    /*
     * The driver is picked here rather than branched on at request time: the BFF driver
     * imports an auto-import that only exists when the BFF is installed, and an alias keeps
     * that file out of the bundle of an app on the `fetch` driver.
     */
    const aliases = {
      '#auth-driver': resolver.resolve(`./runtime/server/drivers/${config.upstream.driver}`),
      '#auth-server': resolver.resolve('./runtime/server/utils/auth'),
      '#auth': resolver.resolve('./runtime/types/session'),
    }
    Object.assign(nuxt.options.alias, aliases)
    // `nuxt.options.nitro` is typed by nitropack's own augmentation of `@nuxt/schema`, which
    // is not in scope while this module is type-checked on its own.
    const nitro = (nuxt.options as unknown as { nitro: { alias?: Record<string, string> } }).nitro
    nitro.alias = { ...nitro.alias, ...aliases }

    const handler = resolver.resolve('./runtime/server/handlers/endpoint')
    for (const endpoint of Object.values(config.endpoints)) {
      addServerHandler({ route: endpoint.route, method: endpoint.method.toLowerCase() as Lowercase<HttpMethod>, handler })
    }

    if (config.upstream.driver === 'bff' && config.upstream.attach) {
      addServerPlugin(resolver.resolve('./runtime/server/plugins/bff-token'))
    }

    const serverUtils = resolver.resolve('./runtime/server/utils/auth')
    addServerImports(
      ['getAuthToken', 'getFreshAuthToken', 'requireAuthToken', 'getAuthHeaders', 'setAuthToken', 'clearAuthToken', 'createAuthError', ...ERROR_UTILS]
        .map(name => ({ name, from: serverUtils })),
    )

    if (client) {
      addPlugin(resolver.resolve('./runtime/app/plugins/auth'))

      const composables = resolver.resolve('./runtime/app/composables/useAuth')
      const sharedErrors = resolver.resolve('./runtime/shared/errors')
      addImports([
        { name: 'useAuth', from: composables },
        { name: 'useAuthConfig', from: composables },
        ...ERROR_UTILS.map(name => ({ name, from: sharedErrors })),
      ])

      addRouteMiddleware({ name: middleware.name, path: resolver.resolve('./runtime/app/middleware/auth') })
      addRouteMiddleware({ name: middleware.guestName, path: resolver.resolve('./runtime/app/middleware/guest') })
      if (middleware.global) {
        addRouteMiddleware({ name: 'auth:global', path: resolver.resolve('./runtime/app/middleware/global'), global: true })
      }
    }

    addTypeTemplate({
      filename: 'types/nuxt-auth-nitro.d.ts',
      getContents: () => `/// <reference path=${JSON.stringify(resolver.resolve('./runtime/types/nitro.d.ts'))} />\nexport {}\n`,
    }, { nitro: true })
    if (client) {
      addTypeTemplate({
        filename: 'types/nuxt-auth-app.d.ts',
        getContents: () => `/// <reference path=${JSON.stringify(resolver.resolve('./runtime/types/app.d.ts'))} />\nexport {}\n`,
      }, { nuxt: true })
    }
  },
})

export default auth
