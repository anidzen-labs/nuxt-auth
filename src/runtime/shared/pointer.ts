/**
 * The subset of RFC 6901 a login response needs: `/token`, `/data/token`, `''` for the whole
 * document. A pointer is used instead of a key name because backends nest the payload
 * differently and nesting is the only thing that varies.
 */

export class InvalidPointerError extends Error {}

export function parsePointer(pointer: string): string[] {
  if (pointer === '') return []
  if (!pointer.startsWith('/')) {
    throw new InvalidPointerError(`A JSON pointer starts with "/" or is empty, got "${pointer}".`)
  }
  return pointer
    .slice(1)
    .split('/')
    .map(segment => segment.replace(/~1/g, '/').replace(/~0/g, '~'))
}

export function readPointer(document: unknown, segments: readonly string[]): unknown {
  let current = document
  for (const segment of segments) {
    if (typeof current !== 'object' || current === null) return undefined
    current = Array.isArray(current)
      ? current[Number(segment)]
      : (current as Record<string, unknown>)[segment]
  }
  return current
}

export function readStringPointer(document: unknown, segments: readonly string[]): string | undefined {
  const value = readPointer(document, segments)
  return typeof value === 'string' && value !== '' ? value : undefined
}
