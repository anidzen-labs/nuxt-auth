/**
 * Resolved by the module to `./bff` or `./fetch` at build time, from `upstream.driver`.
 * Picking the driver with an alias rather than a runtime branch keeps the BFF's auto-import
 * out of the bundle of an app that does not use it, which is what makes the BFF an optional
 * peer dependency instead of a required one.
 */
declare module '#auth-driver' {
  export const driver: import('../core/context').AuthDriver
}
