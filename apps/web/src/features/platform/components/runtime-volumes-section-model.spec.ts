import { describe, expect, it } from 'vitest'
import {
  buildVolumesGridHref,
  hasUnavailableVolumeSizes,
  orphanedVolumesNotice,
  volumeMeasurementProgress,
  volumeDeviceHref,
  volumeSizeSummary
} from './runtime-volumes-section-model'
import type { PlatformVolume, PlatformVolumeSize } from '@/shared/contracts/platform'

const size = (overrides: Partial<PlatformVolumeSize> = {}): PlatformVolumeSize => ({
  volumeName: 'data',
  bytes: null,
  measuredAt: null,
  state: 'unknown',
  ...overrides
})

describe('runtime volumes section model', () => {
  it('builds compact hrefs from the grid query', () => {
    expect(
      buildVolumesGridHref({
        gridQuery: { ownership: 'all', attachment: 'all', deviceStatus: 'all' },
        patch: { application: 'app-1' }
      })
    ).toBe('/runtime/volumes?ownership=all&application=app-1')
  })

  it('describes an estimate with its age, a pending first measurement and an unmeasured volume', () => {
    expect(
      volumeSizeSummary(size({ bytes: 1_572_864, measuredAt: '2026-12-13T11:55:00Z', state: 'measured' }))
    ).toEqual({ value: '1.50 MB', status: 'current', measuredAt: '2026-12-13T11:55:00Z' })
    expect(volumeSizeSummary(size({ bytes: 0, measuredAt: '2026-12-13T08:00:00Z', state: 'stale' }))).toEqual({
      value: '0 B',
      status: 'stale',
      measuredAt: '2026-12-13T08:00:00Z'
    })
    expect(volumeSizeSummary(size({ bytes: 2048, measuredAt: '2026-12-13T08:00:00Z', state: 'measuring' }))).toEqual({
      value: '2.00 KB',
      status: 'updating',
      measuredAt: '2026-12-13T08:00:00Z'
    })
    expect(volumeSizeSummary(size({ state: 'measuring' }))).toEqual({
      value: null,
      status: 'pending',
      measuredAt: null
    })
    expect(volumeSizeSummary(size())).toEqual({ value: null, status: 'unmeasured', measuredAt: null })
  })

  it('describes a size that cannot be measured without a helper image, keeping any older estimate', () => {
    expect(volumeSizeSummary(size({ state: 'unavailable' }))).toEqual({
      value: null,
      status: 'unavailable',
      measuredAt: null
    })
    expect(volumeSizeSummary(size({ bytes: 4096, measuredAt: '2026-12-01T08:00:00Z', state: 'unavailable' }))).toEqual({
      value: '4.00 KB',
      status: 'unavailable',
      measuredAt: '2026-12-01T08:00:00Z'
    })
  })

  it('links a volume to its device only while the device exists', () => {
    expect(volumeDeviceHref({ applicationId: 'app 1', orphaned: false })).toBe('/devices/app%201')
    expect(volumeDeviceHref({ applicationId: 'app-1', orphaned: true })).toBeUndefined()
    expect(volumeDeviceHref({ applicationId: null, orphaned: false })).toBeUndefined()
  })

  it('reports how many sizes are left and the share done since the most seen waiting', () => {
    expect(volumeMeasurementProgress(0, 0)).toEqual({ description: 'Starting the measurement…', percent: null })
    expect(volumeMeasurementProgress(1, 0)).toEqual({
      description: '1 volume left. Sizes fill in as each batch finishes.',
      percent: null
    })
    expect(volumeMeasurementProgress(30, 40).percent).toBe(25)
  })

  it('counts the volumes of removed devices with their known size', () => {
    expect(orphanedVolumesNotice({ orphanedCount: 0, orphanedBytes: 0, measuringCount: 0 })).toBeNull()
    expect(orphanedVolumesNotice({ orphanedCount: 2, orphanedBytes: 1024, measuringCount: 0 })).toEqual({
      title: '2 volumes belong to removed devices',
      size: '1.00 KB'
    })
  })

  it('tells when a listed size needs the helper image', () => {
    const volume = (state: PlatformVolumeSize['state']) => ({ size: size({ state }) }) as PlatformVolume
    expect(hasUnavailableVolumeSizes([volume('measured'), volume('stale')])).toBe(false)
    expect(hasUnavailableVolumeSizes([volume('measured'), volume('unavailable')])).toBe(true)
  })
})
