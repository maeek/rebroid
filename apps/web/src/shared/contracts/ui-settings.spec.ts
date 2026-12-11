import { describe, expect, it } from 'vitest'
import { runtimeSettingsSchema, webSettingsSchema } from './ui-settings'

describe('settings schemas', () => {
  it('match the orchestrator runtime settings bounds', () => {
    const accepts = (settings: object) => runtimeSettingsSchema.partial().safeParse(settings).success
    expect(accepts({ defaultInactivityTimeoutSeconds: -1 })).toBe(true)
    expect(accepts({ defaultInactivityTimeoutSeconds: 86_400 })).toBe(true)
    expect(accepts({ defaultInactivityTimeoutSeconds: -2 })).toBe(false)
    expect(accepts({ defaultInactivityTimeoutSeconds: 86_401 })).toBe(false)
    expect(accepts({ maxApkUploadSizeMb: 512 })).toBe(true)
    expect(accepts({ maxApkUploadSizeMb: 0 })).toBe(false)
    expect(accepts({ maxApkUploadSizeMb: 513 })).toBe(false)
  })

  it('accept every viewer preset and half-step bitrates only', () => {
    const accepts = (settings: object) => webSettingsSchema.partial().safeParse(settings).success
    for (const preset of ['low-latency', 'balanced', 'high-quality', 'bandwidth-saver']) {
      expect(accepts({ defaultViewerPreset: preset })).toBe(true)
    }
    expect(accepts({ defaultViewerPreset: 'ultra' })).toBe(false)
    expect(accepts({ defaultViewerBitrateMbps: 1.5 })).toBe(true)
    expect(accepts({ defaultViewerBitrateMbps: 1.25 })).toBe(false)
  })
})
