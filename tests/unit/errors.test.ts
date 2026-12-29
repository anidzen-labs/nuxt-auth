import { describe, expect, it } from 'vitest'
import { AuthErrorCode, authEnvelope, getAuthErrorCode, isAuthEnvelope, isAuthError, isUnauthorized } from '../../src/runtime/shared/errors'
import { failureFromUpstream } from '../../src/runtime/server/core/errors'

describe('isAuthEnvelope', () => {
  it('accepts a body with a code and rejects everything else', () => {
    expect(isAuthEnvelope({ error: { code: 'invalid_credentials', message: 'No.' } })).toBe(true)
    expect(isAuthEnvelope({ error: { message: 'No.' } })).toBe(false)
    expect(isAuthEnvelope({ error: { code: '' } })).toBe(false)
    expect(isAuthEnvelope('<html>502 Bad Gateway</html>')).toBe(false)
    expect(isAuthEnvelope(null)).toBe(false)
  })
})

describe('getAuthErrorCode', () => {
  const envelope = authEnvelope('invalid_credentials', 'Wrong password.')

  it('finds the code wherever the caller is holding the failure', () => {
    expect(getAuthErrorCode(envelope)).toBe('invalid_credentials')
    expect(getAuthErrorCode({ data: envelope })).toBe('invalid_credentials')
    expect(getAuthErrorCode({ data: { data: envelope } })).toBe('invalid_credentials')
  })

  it('answers undefined for a failure that carries no envelope', () => {
    expect(getAuthErrorCode(new Error('boom'))).toBeUndefined()
    expect(getAuthErrorCode({ data: 'nope' })).toBeUndefined()
  })

  it('matches a specific code through isAuthError', () => {
    expect(isAuthError({ data: envelope }, 'invalid_credentials')).toBe(true)
    expect(isAuthError({ data: envelope }, AuthErrorCode.NoSession)).toBe(false)
    expect(isAuthError({ data: envelope })).toBe(true)
  })
})

describe('isUnauthorized', () => {
  it('reads the status an ofetch rejection and an H3 error each use', () => {
    expect(isUnauthorized({ status: 401 })).toBe(true)
    expect(isUnauthorized({ statusCode: 401 })).toBe(true)
    expect(isUnauthorized({ response: { status: 401 } })).toBe(true)
    expect(isUnauthorized({ status: 502 })).toBe(false)
    expect(isUnauthorized(undefined)).toBe(false)
  })
})

describe('failureFromUpstream', () => {
  it('passes a 4xx envelope through, because the backend is talking to the visitor', () => {
    const body = authEnvelope('invalid_credentials', 'Wrong password.', { email: ['Unknown.'] })

    expect(failureFromUpstream(400, body)).toEqual({ status: 400, body })
  })

  it('replaces a 4xx body that is not an envelope, keeping the status', () => {
    const failure = failureFromUpstream(403, '<html>Forbidden</html>')

    expect(failure.status).toBe(403)
    expect(failure.body).toMatchObject({ error: { code: AuthErrorCode.RequestFailed } })
  })

  it('never lets a 5xx body out, whatever it says', () => {
    const failure = failureFromUpstream(500, { error: { code: 'db_error', message: 'relation "users" does not exist' } })

    expect(failure).toEqual({ status: 502, body: { error: { code: AuthErrorCode.BadGateway, message: 'The authentication service is unavailable.', details: {} } } })
  })

  it('passes any JSON 4xx whole in passthrough mode, challenge tokens included', () => {
    const body = { message: 'Confirm the login.', data: { token: 'otp-challenge' }, errors: {} }

    expect(failureFromUpstream(428, body, 'passthrough')).toEqual({ status: 428, body })
    expect(failureFromUpstream(422, [{ field: 'email' }], 'passthrough')).toEqual({ status: 422, body: [{ field: 'email' }] })
  })

  it('still replaces a non-JSON 4xx and every 5xx in passthrough mode', () => {
    expect(failureFromUpstream(403, '<html>Forbidden</html>', 'passthrough').body).toMatchObject({ error: { code: AuthErrorCode.RequestFailed } })
    expect(failureFromUpstream(401, null, 'passthrough').body).toMatchObject({ error: { code: AuthErrorCode.Unauthorized } })
    expect(failureFromUpstream(500, { message: 'SQLSTATE[42P01]' }, 'passthrough')).toMatchObject({ status: 502, body: { error: { code: AuthErrorCode.BadGateway } } })
  })

  it('does not echo a status the backend invented onto a failed response', () => {
    expect(failureFromUpstream(302, { error: { code: 'moved', message: '' } }).status).toBe(502)
  })
})
