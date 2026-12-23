import { describe, expect, it } from 'vitest'
import { webSettingsSchema } from './ui-settings'

describe('web settings schema', () => {
  it('accepts every viewer preset and half-step bitrates only', () => {
    const accepts = (settings: object) => webSettingsSchema.partial().safeParse(settings).success
    for (const preset of ['low-latency', 'balanced', 'high-quality', 'bandwidth-saver']) {
      expect(accepts({ defaultViewerPreset: preset })).toBe(true)
    }
    expect(accepts({ defaultViewerPreset: 'ultra' })).toBe(false)
    expect(accepts({ defaultViewerBitrateMbps: 1.5 })).toBe(true)
    expect(accepts({ defaultViewerBitrateMbps: 1.25 })).toBe(false)
  })
})
