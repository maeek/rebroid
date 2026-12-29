import { describe, expect, it } from 'vitest'
import {
  platformContainersGridResult,
  platformImagesGridResult,
  platformVolumesGridResult
} from './platform-grid-utils'
import type {
  OnDockerHost,
  PlatformContainer,
  PlatformInventoryImage,
  PlatformVolume
} from '@/shared/contracts/platform'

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
  update: null,
  updateReference: null,
  updateCheckedAt: null,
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

  it('sorts by what needs something done, and finds the images of one status', () => {
    const states = [
      image('unnamed', { repoTags: [] }),
      image('current', { update: 'current' }),
      image('available', { update: 'available' }),
      image('unchecked', { updateReference: 'unchecked:latest' }),
      image('local', { update: 'local' }),
      image('failed', { update: 'failed' })
    ]
    const shown = (query: Parameters<typeof platformImagesGridResult>[1]) =>
      platformImagesGridResult(states, query).items.map(item => item.id)
    expect(shown({ sort: 'status:asc' }).slice(0, 2)).toEqual(['available', 'failed'])
    expect(shown({ sort: 'status:asc' }).slice(-2)).toEqual(['current', 'local'])
    expect(shown({ status: 'unchecked' })).toEqual(['unchecked'])
    expect(shown({ status: 'local' })).toEqual(['local'])
  })

  it('puts images without a real date last either way', () => {
    const dated = [
      image('epoch', { createdAt: '1970-01-01T00:00:00Z' }),
      image('old', { createdAt: '2025-01-01T00:00:00Z' }),
      image('new', { createdAt: '2026-01-01T00:00:00Z' })
    ]
    const shown = (sort?: string) => platformImagesGridResult(dated, { sort }).items.map(item => item.id)
    expect(shown()).toEqual(['new', 'old', 'epoch'])
    expect(shown('createdAt:asc')).toEqual(['old', 'new', 'epoch'])
  })

  it('knows about Android only from images that devices could run', () => {
    const redroid = { repoTags: ['redroid/redroid:14.0.0-latest'] }
    const plain = platformImagesGridResult([image('nginx'), image('remote', { ...attic, ...redroid })])
    expect(plain.facets).toEqual({ android: false, androidVersions: [], architectures: [] })

    const mixed = [image('nginx'), image('device', redroid)]
    expect(platformImagesGridResult(mixed).facets.android).toBe(true)
    expect(platformImagesGridResult(mixed, { runtimeKind: 'redroid' }).items.map(item => item.id)).toEqual(['device'])
    expect(platformImagesGridResult(mixed, { gmsMode: 'none' }).items.map(item => item.id)).toEqual(['device'])
    expect(platformImagesGridResult(mixed, { runtimeKind: 'generic' }).items.map(item => item.id)).toEqual(['nginx'])
  })
})

describe('platformContainersGridResult', () => {
  const container = (
    id: string,
    overrides: Partial<OnDockerHost<PlatformContainer>> = {}
  ): OnDockerHost<PlatformContainer> => ({
    ...localHost,
    id,
    shortId: id,
    names: [id],
    state: 'running',
    managed: false,
    orphaned: false,
    applicationId: null,
    component: null,
    image: `${id}:latest`,
    imageId: `sha256:${id}`,
    command: '',
    createdAt: '2026-12-01T10:00:00.000Z',
    status: 'Up',
    labels: {},
    ports: [],
    networks: [],
    ...overrides
  })
  const containers = [
    container('stopped'),
    container('busy', { usage: { cpuPercent: 90, memoryBytes: 10 }, update: 'current' }),
    container('idle', { usage: { cpuPercent: 1, memoryBytes: 500 }, update: 'available' })
  ]
  const ids = (query: Parameters<typeof platformContainersGridResult>[1]) =>
    platformContainersGridResult(containers, query).items.map(item => item.id)

  it('sorts by usage, with containers that have none last either way', () => {
    expect(ids({ sort: 'cpu:desc' })).toEqual(['busy', 'idle', 'stopped'])
    expect(ids({ sort: 'cpu:asc' })).toEqual(['idle', 'busy', 'stopped'])
    expect(ids({ sort: 'memory:desc' })).toEqual(['idle', 'busy', 'stopped'])
  })

  it('puts containers with an update first', () => {
    expect(ids({ sort: 'update:asc' })).toEqual(['idle', 'stopped', 'busy'])
  })

  it('finds the containers that nobody asked about, and not those that nobody can ask about', () => {
    const rows = [
      container('unchecked', { update: null, updateReference: 'web:1' }),
      container('machine', { update: null, updateReference: null }),
      container('failed', { update: 'failed', updateReference: 'web:1' })
    ]
    const found = (update: 'unchecked' | 'failed') =>
      platformContainersGridResult(rows, { update }).items.map(item => item.id)
    expect(found('unchecked')).toEqual(['unchecked'])
    expect(found('failed')).toEqual(['failed'])
  })

  it('finds the containers of an image by its name and by its id', () => {
    expect(ids({ image: 'busy:latest' })).toEqual(['busy'])
    expect(ids({ image: 'sha256:busy' })).toEqual(['busy'])
    expect(ids({ image: 'busy' })).toEqual(['busy'])
  })
})
