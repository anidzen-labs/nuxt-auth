import { describe, expect, it } from 'vitest'
import { InvalidPointerError, parsePointer, readPointer, readStringPointer } from '../../src/runtime/shared/pointer'

describe('parsePointer', () => {
  it('reads an empty pointer as the whole document', () => {
    expect(parsePointer('')).toEqual([])
  })

  it('unescapes ~1 and ~0 in that order', () => {
    expect(parsePointer('/a~1b/c~0d')).toEqual(['a/b', 'c~d'])
    expect(parsePointer('/~01')).toEqual(['~1'])
  })

  it('refuses a pointer that does not start with a slash', () => {
    expect(() => parsePointer('token')).toThrow(InvalidPointerError)
  })
})

describe('readPointer', () => {
  const document = { data: { token: 'abc', items: [{ id: 1 }, { id: 2 }] } }

  it('walks objects and arrays', () => {
    expect(readPointer(document, ['data', 'token'])).toBe('abc')
    expect(readPointer(document, ['data', 'items', '1', 'id'])).toBe(2)
  })

  it('returns the document itself for an empty pointer', () => {
    expect(readPointer(document, [])).toBe(document)
  })

  it('answers undefined instead of throwing when the path is not there', () => {
    expect(readPointer(document, ['data', 'missing', 'deeper'])).toBeUndefined()
    expect(readPointer(null, ['data'])).toBeUndefined()
    expect(readPointer('a string', ['length'])).toBeUndefined()
  })
})

describe('readStringPointer', () => {
  it('accepts only a non-empty string, so an empty token is not mistaken for one', () => {
    expect(readStringPointer({ token: 'abc' }, ['token'])).toBe('abc')
    expect(readStringPointer({ token: '' }, ['token'])).toBeUndefined()
    expect(readStringPointer({ token: 42 }, ['token'])).toBeUndefined()
  })
})
