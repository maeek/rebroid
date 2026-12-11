import { describe, expect, it } from 'vitest'
import { deviceModelLabel, deviceProfileFields, deviceSoftwareLabel } from './device-profile'
import type { ExternalDevice } from '@/shared/contracts/external-device'

const connection = (overrides: Partial<ExternalDevice['connection']> = {}): ExternalDevice['connection'] => ({
  state: 'disconnected',
  failure: null,
  attemptId: null,
  attachmentId: null,
  observedAt: null,
  ...overrides
})

describe('device profile', () => {
  it('names the model with its manufacturer once', () => {
    expect(deviceModelLabel({ manufacturer: 'samsung', model: 'SM-S931B' })).toBe('Samsung SM-S931B')
    expect(deviceModelLabel({ manufacturer: 'Google', model: 'Google Pixel 9' })).toBe('Google Pixel 9')
    expect(deviceModelLabel({ manufacturer: 'Xiaomi', model: '' })).toBe('Xiaomi')
    expect(deviceModelLabel({ manufacturer: '', model: '' })).toBe('Not reported')
  })

  it('adds One UI to the Android version on Samsung phones', () => {
    expect(deviceSoftwareLabel({ androidRelease: '17', sdk: '37', oneUi: '90000' })).toBe('17 (API 37) · One UI 9.0')
    expect(deviceSoftwareLabel({ androidRelease: '16', sdk: '36' })).toBe('16 (API 36)')
  })

  it('keeps the same rows before the first connection', () => {
    const before = deviceProfileFields(connection())
    expect(before.map(field => field.value)).toEqual([
      'Not reported yet',
      'Not reported yet',
      'Not reported yet',
      'Not reported yet'
    ])
    const after = deviceProfileFields(
      connection({
        displaySize: { width: 1080, height: 2340 },
        profile: {
          manufacturer: 'samsung',
          model: 'SM-S931B',
          androidRelease: '17',
          sdk: '37',
          oneUi: '90000',
          extraDisplay: 'samsung-dex'
        }
      })
    )
    expect(after.map(field => field.label)).toEqual(before.map(field => field.label))
    expect(after.map(field => field.value)).toEqual([
      'Samsung SM-S931B',
      '17 (API 37) · One UI 9.0',
      '1080 × 2340',
      'Samsung DeX'
    ])
    expect(
      deviceProfileFields(
        connection({ profile: { manufacturer: 'motorola', model: 'moto g', androidRelease: '9', sdk: '28' } })
      )[3].value
    ).toBe('None')
    expect(
      deviceProfileFields(
        connection({ profile: { manufacturer: 'motorola', model: 'moto g', androidRelease: '9', sdk: '28' } })
      )[2].value
    ).toBe('Not reported')
  })
})
