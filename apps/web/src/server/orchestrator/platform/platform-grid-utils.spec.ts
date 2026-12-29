import { describe, expect, it } from 'vitest'
import { platformImagesGridResult, platformVolumesGridResult } from './platform-grid-utils'
import type { OnDockerHost, PlatformInventoryImage, PlatformVolume } from '@/shared/contracts/platform'

const localHost = { hostId: 'local', hostName: 'This host' }
const attic = { hostId: '0b6f8a52-3c1e-4d7a-9f10-2e5b7c8d9a01', hostName: 'Attic' }

const volume = (overrides: Partial<OnDockerHost<PlatformVolume>> = {}): OnDockerHost<PlatformVolume> => ({
  ...localHost,
  name: 'rebroid-data-1',
  driver: 'local',
  scope: 'local',
  createdAt: '2026-12-01T10:00:00.000Z',
  labels: {},
  managed: true,
  applicationId: 'app-1',
  applicationName: 'Pixel',
  profile: null,
  orphaned: false,
  containers: [],
  size: { volumeName: 'rebroid-data-1', bytes: null, measuredAt: null, state: 'unknown', failure: null },
  ...overrides
})

const sized = (name: string, bytes: number | null, extra: Partial<OnDockerHost<PlatformVolume>> = {}) =>
  volume({
    name,
    size: {
      volumeName: name,
      bytes,
      measuredAt: bytes === null ? null : '2026-12-13T11:55:00.000Z',
      state: 'measured',
      failure: null
    },
    ...extra
  })

describe('platform volumes grid', () => {
  const volumes = [
    sized('rebroid-data-1', 2_048, { containers: [{ id: 'c1', name: 'runtime-1' }] }),
    sized('rebroid-data-1-work', 8_192, { profile: 'work' }),
    sized('rebroid-data-2', null, { applicationId: 'app-2', applicationName: 'Tablet' }),
    sized('scratch', 1, { managed: false, applicationId: null, applicationName: null, driver: 'nfs' })
  ]

  it('shows every volume by default and only those of Rebroid on request', () => {
    expect(platformVolumesGridResult(volumes, { ownership: 'managed' }).items.map(item => item.name)).toEqual([
      'rebroid-data-1',
      'rebroid-data-1-work',
      'rebroid-data-2'
    ])
    expect(platformVolumesGridResult(volumes).items).toHaveLength(4)
  })

  it('filters by device, driver and mounting containers, and searches names, profiles and containers', () => {
    const all = { ownership: 'all' } as const
    expect(platformVolumesGridResult(volumes, { ...all, application: 'app-2' }).items.map(v => v.name)).toEqual([
      'rebroid-data-2'
    ])
    expect(platformVolumesGridResult(volumes, { ...all, driver: 'nfs' }).items.map(v => v.name)).toEqual(['scratch'])
    expect(platformVolumesGridResult(volumes, { attachment: 'attached' }).items.map(v => v.name)).toEqual([
      'rebroid-data-1'
    ])
    expect(platformVolumesGridResult(volumes, { ownership: 'managed', attachment: 'unattached' }).items).toHaveLength(2)
    expect(platformVolumesGridResult(volumes, { q: 'WORK' }).items.map(v => v.name)).toEqual(['rebroid-data-1-work'])
    expect(platformVolumesGridResult(volumes, { q: 'runtime-1' }).items.map(v => v.name)).toEqual(['rebroid-data-1'])
    expect(platformVolumesGridResult(volumes, { q: 'tablet' }).items.map(v => v.name)).toEqual(['rebroid-data-2'])
  })

  it('sorts by estimated size with unmeasured volumes last', () => {
    expect(
      platformVolumesGridResult(volumes, { ownership: 'managed', sort: 'sizeBytes:desc' }).items.map(v => v.name)
    ).toEqual(['rebroid-data-1-work', 'rebroid-data-1', 'rebroid-data-2'])
    expect(
      platformVolumesGridResult(volumes, { ownership: 'managed', sort: 'sizeBytes:asc' }).items.map(v => v.name)
    ).toEqual(['rebroid-data-1', 'rebroid-data-1-work', 'rebroid-data-2'])
  })

  it('keeps volumes of the same name on two hosts apart, in one order', () => {
    const everywhere = [sized('data', 1), sized('cache', 1, attic), sized('data', 1, attic), sized('cache', 1)]
    const shown = (query: Parameters<typeof platformVolumesGridResult>[1]) =>
      platformVolumesGridResult(everywhere, query).items.map(({ name, hostName }) => `${name} ${hostName}`)

    expect(shown({})).toEqual(['cache Attic', 'cache This host', 'data Attic', 'data This host'])
    expect(shown({ host: attic.hostId })).toEqual(['cache Attic', 'data Attic'])
    expect(shown({ host: 'gone' })).toEqual([])
  })

  it('offers driver and device facets from every volume', () => {
    expect(platformVolumesGridResult(volumes).facets).toEqual({
      drivers: ['local', 'nfs'],
      applications: ['app-1', 'app-2'],
      applicationNames: { 'app-1': 'Pixel', 'app-2': 'Tablet' }
    })
  })

  it('lists the volumes of removed devices on request and sums their known sizes', () => {
    const withRemoved = [
      ...volumes,
      sized('rebroid-gone-1', 4_096, { applicationId: 'gone', applicationName: null, orphaned: true }),
      sized('rebroid-gone-2', null, { applicationId: 'gone', applicationName: null, orphaned: true })
    ]

    expect(platformVolumesGridResult(withRemoved, { deviceStatus: 'removed' }).items.map(v => v.name)).toEqual([
      'rebroid-gone-1',
      'rebroid-gone-2'
    ])
    expect(platformVolumesGridResult(withRemoved, { q: 'rebroid-data-1-work' }).summary).toEqual({
      orphanedCount: 2,
      orphanedBytes: 4_096,
      measuringCount: 0
    })
  })

  it('counts sizes being measured across every volume, whatever the filters show', () => {
    const measuring = (name: string, extra: Partial<OnDockerHost<PlatformVolume>> = {}) =>
      volume({
        name,
        size: { volumeName: name, bytes: null, measuredAt: null, state: 'measuring', failure: null },
        ...extra
      })

    expect(
      platformVolumesGridResult(
        [...volumes, measuring('rebroid-new'), measuring('outside', { managed: false, applicationId: null })],
        { driver: 'nfs' }
      ).summary.measuringCount
    ).toBe(2)
  })
})

const image = (
  id: string,
  overrides: Partial<OnDockerHost<PlatformInventoryImage>> = {}
): OnDockerHost<PlatformInventoryImage> => ({
  ...localHost,
  id,
  shortId: id,
  repoTags: [`${id}:latest`],
  repoDigests: [],
  sizeBytes: 1,
  sharedSizeBytes: 0,
  virtualSizeBytes: 1,
  createdAt: '2026-12-01T10:00:00.000Z',
  labels: {},
  managed: true,
  containers: 0,
  runtimeMetadata: null,
  runtimeMetadataSource: null,
  applications: [],
  ...overrides
})

describe('platformImagesGridResult', () => {
  const images = [
    image('runtime', { applications: [{ id: 'app-1', name: 'Signal' }] }),
    image('running', { containers: 1 }),
    image('spare'),
    image('uncounted', { containers: -1 })
  ]
  const ids = (query: Parameters<typeof platformImagesGridResult>[1]) =>
    platformImagesGridResult(images, query).items.map(item => item.id)

  it('counts an image a device is configured to run as in use without a container', () => {
    expect(ids({ usage: 'in-use' }).toSorted()).toEqual(['running', 'runtime'])
    expect(ids({ usage: 'unused' })).toEqual(['spare'])
    expect(ids({ usage: 'unknown' })).toEqual(['uncounted'])
  })

  it('finds an image by the name of a device that runs it', () => {
    expect(ids({ q: 'signal' })).toEqual(['runtime'])
  })
})
