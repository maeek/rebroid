import { platformVolumesGridResult } from '@/server/orchestrator/platform/platform-grid-utils'
import { platformGridQueryFromSearchParams } from '@/shared/model/platform/platform-grid-search'
import { StandardPage } from '@/shared/ui/page/page-layout'
import { RuntimeVolumePageContent } from '../details/runtime-volume-detail'
import { RuntimeVolumesPageClient } from './runtime-volumes-page-client'
import type { PlatformContainer, PlatformVolume, PlatformVolumeSize } from '@/shared/contracts/platform'
import type { VolumeResourceView } from '@/shared/model/platform/platform-resource-view'

/** Volume page states for the skeleton contract route and its browser tests. */
export type RuntimeVolumesPreviewState = 'normal' | 'measuring' | 'unavailable' | 'removed' | 'empty'

const hour = 3_600_000
const at = (hoursAgo: number) => new Date(Date.parse('2026-12-13T12:00:00Z') - hoursAgo * hour).toISOString()

const size = (
  volumeName: string,
  state: PlatformVolumeSize['state'],
  bytes: number | null,
  hoursAgo = 2
): PlatformVolumeSize => ({
  volumeName,
  state,
  bytes,
  measuredAt: bytes === null ? null : at(hoursAgo),
  failure: state === 'failed' ? { reason: mountFailure, failedAt: at(0.2) } : null
})

const mountFailure =
  "Docker could not mount this volume: error while mounting volume '/var/lib/docker/volumes/rebroid-app-1c9e7b42-data/_data': failed to mount local volume: mount /srv/android/tablet:/var/lib/docker/volumes/rebroid-app-1c9e7b42-data/_data, flags: 0x1000: no such file or directory"

const device = (
  name: string,
  applicationId: string,
  applicationName: string | null,
  sizeState: PlatformVolumeSize['state'],
  bytes: number | null,
  extra: Partial<PlatformVolume> = {}
): PlatformVolume => ({
  name,
  driver: 'local',
  scope: 'local',
  createdAt: at(24 * 9),
  labels: {},
  managed: true,
  applicationId,
  applicationName,
  profile: null,
  orphaned: applicationName === null,
  containers: [],
  size: size(name, sizeState, bytes),
  ...extra
})

const pixelId = '6a0d2f51-8b3c-4f7e-9c21-5d4e3b2a1f00'
const tabletId = '1c9e7b42-3d5a-4e6f-8a7b-9c0d1e2f3a4b'
const removedId = '3f1c9a52-7d0e-4c55-9a7e-0f6b2d1e8c44'

const baseVolumes = (): PlatformVolume[] => [
  device('rebroid-app-6a0d2f51-data', pixelId, 'Pixel 8 test', 'measured', 6.4 * 1024 ** 3, {
    containers: [{ id: 'a'.repeat(64), name: 'rebroid-app-6a0d2f51' }]
  }),
  device('rebroid-app-6a0d2f51-data-work', pixelId, 'Pixel 8 test', 'measured', 812 * 1024 ** 2, { profile: 'work' }),
  device('rebroid-app-1c9e7b42-data', tabletId, 'Tablet checkout', 'failed', 2.1 * 1024 ** 3),
  device('rebroid-app-1c9e7b42-data-qa', tabletId, 'Tablet checkout', 'unknown', null, { profile: 'qa' }),
  device('rebroid-app-3f1c9a52-data', removedId, null, 'measured', 3.3 * 1024 ** 3),
  device('rebroid-app-3f1c9a52-data-beta', removedId, null, 'measured', 450 * 1024 ** 2, { profile: 'beta' }),
  {
    ...device('buildkit-cache', '', null, 'measured', 9.7 * 1024 ** 3),
    managed: false,
    applicationId: null,
    orphaned: false
  }
]

const volumesFor = (state: RuntimeVolumesPreviewState) => {
  if (state === 'empty') return []
  const volumes = baseVolumes()
  if (state === 'measuring') {
    return volumes.map((volume, index) =>
      index < 4 ? { ...volume, size: { ...volume.size, state: 'measuring' as const } } : volume
    )
  }
  if (state === 'unavailable') {
    return volumes.map(volume =>
      volume.size.bytes === null
        ? { ...volume, size: { ...volume.size, state: 'unavailable' as const, failure: null } }
        : { ...volume, size: { ...volume.size, state: 'measured' as const, failure: null } }
    )
  }
  return volumes
}

export const RuntimeVolumesPreview = ({ state }: { state: RuntimeVolumesPreviewState }) => {
  const gridQuery = platformGridQueryFromSearchParams({
    ownership: 'managed',
    deviceStatus: state === 'removed' ? 'removed' : undefined
  })
  const volumes = volumesFor(state).map(volume => ({ ...volume, hostId: 'local', hostName: 'This host' }))
  return (
    <RuntimeVolumesPageClient
      source={{
        value: {
          ok: true,
          data: {
            gridQuery,
            grid: {
              ...platformVolumesGridResult(volumes, gridQuery),
              hosts: [{ id: 'local', name: 'This host' }],
              unavailableHosts: []
            }
          }
        }
      }}
    />
  )
}

/** Volume page states for the skeleton contract route and its browser tests. */
export type RuntimeVolumeDetailPreviewState = 'measured' | 'failed' | 'unmeasured' | 'measuring' | 'removed'

const mountingContainer: PlatformContainer = {
  id: 'a'.repeat(64),
  shortId: 'a'.repeat(12),
  names: ['rebroid-app-6a0d2f51'],
  image: 'redroid/redroid:14.0.0-latest',
  imageId: `sha256:${'b'.repeat(64)}`,
  command: '/init',
  createdAt: at(24 * 9),
  state: 'running',
  status: 'Up 2 hours',
  labels: {},
  managed: true,
  orphaned: false,
  applicationId: pixelId,
  applicationName: 'Pixel 8 test',
  component: 'redroid',
  ports: [],
  networks: ['rebroid-app-6a0d2f51']
}

const detailVolume = (state: RuntimeVolumeDetailPreviewState): PlatformVolume => {
  const labels = {
    'com.rebroid.managed': 'true',
    'com.rebroid.application-id': pixelId,
    'com.rebroid.component': 'data',
    'com.rebroid.resource-prefix': 'rebroid'
  }
  if (state === 'removed')
    return device('rebroid-app-3f1c9a52-data', removedId, null, 'measured', 3.3 * 1024 ** 3, { labels })
  const sizes: Record<Exclude<RuntimeVolumeDetailPreviewState, 'removed'>, PlatformVolumeSize> = {
    measured: size('rebroid-app-6a0d2f51-data', 'measured', 6.4 * 1024 ** 3, 30),
    failed: size('rebroid-app-6a0d2f51-data', 'failed', 6.4 * 1024 ** 3, 30),
    unmeasured: size('rebroid-app-6a0d2f51-data', 'unknown', null),
    measuring: size('rebroid-app-6a0d2f51-data', 'measuring', null)
  }
  return device('rebroid-app-6a0d2f51-data', pixelId, 'Pixel 8 test', 'measured', null, {
    labels,
    containers: [{ id: mountingContainer.id, name: mountingContainer.names[0] }],
    size: sizes[state]
  })
}

export const RuntimeVolumeDetailPreview = ({
  state,
  view
}: {
  state: RuntimeVolumeDetailPreviewState
  view: VolumeResourceView
}) => {
  const volume = detailVolume(state)
  return (
    <StandardPage className='gap-2'>
      <RuntimeVolumePageContent
        view={view}
        details={{
          hostId: 'local',
          volume,
          relatedContainers: volume.containers.length ? [mountingContainer] : [],
          inspect: {
            CreatedAt: volume.createdAt,
            Driver: 'local',
            Labels: volume.labels,
            Mountpoint: `/var/lib/docker/volumes/${volume.name}/_data`,
            Name: volume.name,
            Options: state === 'failed' ? { device: '/srv/android/tablet', o: 'bind', type: 'none' } : null,
            Scope: 'local'
          }
        }}
      />
    </StandardPage>
  )
}
