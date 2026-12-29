import type { H3Event } from 'h3'

export type BffFetch = (event: H3Event, path: string, options?: Record<string, unknown>) => Promise<unknown>

let implementation: BffFetch = () => {
  throw new Error('bffFetch was called without stubBffFetch()')
}

export const bffFetch: BffFetch = (event, path, options) => implementation(event, path, options)

export function stubBffFetch(next: BffFetch) {
  implementation = next
}
