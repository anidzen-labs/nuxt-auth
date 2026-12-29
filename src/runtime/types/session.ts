/**
 * The registry an app fills in to type the user everywhere `useAuth()` is called:
 *
 * ```ts
 * // app/types/auth.d.ts
 * declare module '#auth' {
 *   interface AuthTypes {
 *     user: Schemas['SellerOut']
 *   }
 * }
 * ```
 *
 * A registry rather than an `AuthUser` interface to extend: augmenting an interface with
 * nothing of its own is what an app would have to write, and that is an ESLint error in
 * every house config. This way the exception lives here, once.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface AuthTypes {}

/** The app's user type, or an untyped record until the app declares one. */
export type AuthUser = AuthTypes extends { user: infer TUser } ? TUser : Record<string, unknown>
