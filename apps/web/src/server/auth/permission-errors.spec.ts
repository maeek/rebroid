import { describe, expect, it } from 'vitest'
import { assertPermission, assertPlatformAdmin, forbiddenError } from './permission-errors'

describe('permission errors', () => {
  it('builds a 403 forbidden error', () => {
    expect(forbiddenError('No.')).toMatchObject({ message: 'No.', code: 'forbidden', status: 403 })
  })

  it('asserts a single permission', () => {
    expect(() => assertPermission({ 'apks:review': true }, 'apks:review', 'No.')).not.toThrow()
    expect(() => assertPermission({}, 'apks:review', 'No.')).toThrow(
      expect.objectContaining({ message: 'No.', code: 'forbidden', status: 403 })
    )
  })

  it('asserts platform administrators', () => {
    expect(() => assertPlatformAdmin({ isPlatformAdmin: true })).not.toThrow()
    expect(() => assertPlatformAdmin({ isPlatformAdmin: false })).toThrow(
      expect.objectContaining({ message: 'Administrator access is required.', code: 'forbidden', status: 403 })
    )
  })
})
