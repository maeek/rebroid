import { afterEach, describe, expect, it } from 'vitest'
import { createMfaSecret, decryptMfaSecret, encryptMfaSecret } from './mfa-crypto'

describe('MFA cryptography', () => {
  afterEach(() => delete process.env.MFA_ENCRYPTION_KEY)

  it('encrypts secrets with authenticated encryption', () => {
    process.env.MFA_ENCRYPTION_KEY = 'test-encryption-key-that-is-at-least-32-characters'
    const secret = createMfaSecret()
    const encrypted = encryptMfaSecret(secret)
    expect(encrypted).not.toContain(secret)
    expect(decryptMfaSecret(encrypted)).toBe(secret)
  })
})
