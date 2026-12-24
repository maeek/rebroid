import { createTranslator } from 'next-intl'
import { describe, expect, it } from 'vitest'
import { loadMessages } from '@/i18n/load-messages'
import {
  buildVolumesGridHref,
  hasUnavailableVolumeSizes,
  measurableVolumes,
  orphanedVolumesNotice,
  unmeasuredVolumeNames,
  volumeHref,
  volumeNameBatches,
  volumeRef,
  volumeRemovalBlock,
  volumeRemovalBlocker,
  volumeMeasurementProgress,
  volumeDeviceHref,
  volumeSizeSummary
} from './runtime-volumes-section-model'
import type { OnDockerHost, PlatformVolume, PlatformVolumeSize } from '@/shared/contracts/platform'

const t = createTranslator({ locale: 'en', messages: loadMessages('en'), namespace: 'platform' })

const size = (overrides: Partial<PlatformVolumeSize> = {}): PlatformVolumeSize => ({
  volumeName: 'data',
  bytes: null,
  measuredAt: null,
  state: 'unknown',
  failure: null,
  ...overrides
})

const local = { hostId: 'local', hostName: 'This machine' }
const remote = { hostId: '0d3f6a52-7c1e-4b88-9a55-2f6f4c1d7e90', hostName: 'Lab' }

describe('runtime volumes section model', () => {
  it('builds compact hrefs from the grid query', () => {
    expect(
      buildVolumesGridHref({
        gridQuery: { ownership: 'all', attachment: 'all', deviceStatus: 'all' },
        patch: { application: 'app-1' }
      })
    ).toBe('/admin/docker/volumes?ownership=all&application=app-1')
  })

  it('describes a measured size with its age, a running measurement and an unmeasured volume', () => {
    expect(
      volumeSizeSummary(size({ bytes: 1_572_864, measuredAt: '2026-12-13T11:55:00Z', state: 'measured' }))
    ).toEqual({ value: '1.50 MB', status: 'current', measuredAt: '2026-12-13T11:55:00Z', failureReason: null })
    expect(volumeSizeSummary(size({ bytes: 2048, measuredAt: '2026-12-13T08:00:00Z', state: 'measuring' }))).toEqual({
      value: '2.00 KB',
      status: 'updating',
      measuredAt: '2026-12-13T08:00:00Z',
      failureReason: null
    })
    expect(volumeSizeSummary(size({ state: 'measuring' }))).toMatchObject({ value: null, status: 'pending' })
    expect(volumeSizeSummary(size())).toEqual({
      value: null,
      status: 'unmeasured',
      measuredAt: null,
      failureReason: null
    })
  })

  it('describes a failed measurement with its reason, keeping any older size', () => {
    const failure = { reason: 'Docker could not mount this volume: no such file', failedAt: '2026-12-13T12:00:00Z' }
    expect(volumeSizeSummary(size({ state: 'failed', failure }))).toEqual({
      value: null,
      status: 'failed',
      measuredAt: null,
      failureReason: failure.reason
    })
    expect(
      volumeSizeSummary(size({ bytes: 4096, measuredAt: '2026-12-01T08:00:00Z', state: 'failed', failure }))
    ).toMatchObject({ value: '4.00 KB', status: 'failed', failureReason: failure.reason })
  })

  it('describes a size that cannot be measured without a helper image', () => {
    expect(volumeSizeSummary(size({ state: 'unavailable' }))).toMatchObject({ value: null, status: 'unavailable' })
  })

  it('links a volume to its own page and names the ones never measured', () => {
    expect(volumeHref({ hostId: 'local', name: 'immich_app data' })).toBe(
      '/admin/docker/volumes/local/immich_app%20data'
    )
    const volume = (name: string, patch: Partial<PlatformVolumeSize>) => ({ ...local, name, size: size(patch) })
    expect(
      unmeasuredVolumeNames([
        volume('new', {}),
        volume('queued', { state: 'measuring' }),
        volume('broken', { state: 'failed' }),
        volume('sized', { bytes: 1, measuredAt: '2026-12-13T08:00:00Z', state: 'measured' })
      ])
    ).toEqual(['new'])
  })

  it('keeps the host of a volume in its link and in what an action is sent', () => {
    const volume = { ...remote, name: 'data' }
    expect(volumeHref(volume)).toBe(`/admin/docker/volumes/${remote.hostId}/data`)
    expect(volumeRef(volume)).toEqual({ hostId: remote.hostId, id: 'data' })
  })

  it('leaves the volumes of other hosts out of everything about sizes', () => {
    const volumes = [local, remote].map(host => ({ ...host, name: 'data', size: size() }))
    expect(measurableVolumes(volumes)).toEqual([volumes[0]])
    expect(unmeasuredVolumeNames(volumes)).toEqual(['data'])
    expect(unmeasuredVolumeNames([volumes[1]])).toEqual([])
    expect(hasUnavailableVolumeSizes([{ ...remote, size: size({ state: 'unavailable' }) }])).toBe(false)
  })

  it('removes only volumes no container mounts and no existing device owns', () => {
    const base = { managed: true, applicationId: 'app-1', orphaned: false, containers: [] }
    expect(volumeRemovalBlocker(t, base)).toContain('existing machine')
    expect(volumeRemovalBlocker(t, { ...base, orphaned: true })).toBeNull()
    expect(volumeRemovalBlocker(t, { ...base, managed: false, applicationId: null })).toBeNull()
    expect(volumeRemovalBlocker(t, { ...base, orphaned: true, containers: [{ id: 'c', name: 'c' }] })).toBe(
      'A container mounts it. Remove them first.'
    )
    expect(volumeRemovalBlock({ ...base, orphaned: true, containers: [{ id: 'c', name: 'c' }] })).toEqual({
      reason: 'mounted',
      containers: 1
    })
  })

  it('splits volume names into requests of at most 1000', () => {
    const names = Array.from({ length: 2001 }, (_, index) => `v${index}`)
    expect(volumeNameBatches(names).map(batch => batch.length)).toEqual([1000, 1000, 1])
    expect(volumeNameBatches([])).toEqual([])
  })

  it('links the home folder of a container workspace to its page', () => {
    const labels = { 'com.rebroid.kind': 'container-workspace' }
    expect(volumeDeviceHref({ applicationId: 'one', labels, orphaned: false })).toBe('/machines/containers/one')
  })

  it('links a volume to its device only while the device exists', () => {
    expect(volumeDeviceHref({ applicationId: 'app 1', labels: {}, orphaned: false })).toBe('/machines/android/app%201')
    expect(volumeDeviceHref({ applicationId: 'app-1', labels: {}, orphaned: true })).toBeUndefined()
    expect(volumeDeviceHref({ applicationId: null, labels: {}, orphaned: false })).toBeUndefined()
  })

  it('reports how many sizes are left and the share done since the most seen waiting', () => {
    expect(volumeMeasurementProgress(t, 0, 0)).toEqual({ description: 'Starting the measurement…', percent: null })
    expect(volumeMeasurementProgress(t, 1, 0)).toEqual({
      description: '1 volume left. Sizes fill in as each batch finishes, and you can leave this page.',
      percent: null
    })
    expect(volumeMeasurementProgress(t, 30, 40).percent).toBe(25)
  })

  it('counts the volumes of removed devices with their known size', () => {
    expect(orphanedVolumesNotice({ orphanedCount: 0, orphanedBytes: 0, measuringCount: 0 })).toBeNull()
    expect(orphanedVolumesNotice({ orphanedCount: 2, orphanedBytes: 1024, measuringCount: 0 })).toEqual({
      count: 2,
      bytes: 1024
    })
  })

  it('tells when a listed size needs the helper image', () => {
    const volume = (state: PlatformVolumeSize['state']) =>
      ({ ...local, size: size({ state }) }) as OnDockerHost<PlatformVolume>
    expect(hasUnavailableVolumeSizes([volume('measured'), volume('failed')])).toBe(false)
    expect(hasUnavailableVolumeSizes([volume('measured'), volume('unavailable')])).toBe(true)
  })
})
