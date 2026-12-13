import { platformVolumesGridResult } from '@/server/orchestrator/platform/platform-grid-utils'
import { RuntimeVolumesPageClient } from './runtime-volumes-page-client'
import type { PlatformVolume, PlatformVolumeSize, PlatformVolumesGridQuery } from '@/shared/contracts/platform'

/** Volume page states for the skeleton contract route and its browser tests. */
export type RuntimeVolumesPreviewState = 'normal' | 'measuring' | 'unavailable' | 'removed' | 'empty'

const hour = 3_600_000
const at = (hoursAgo: number) => new Date(Date.parse('2026-12-13T12:00:00Z') - hoursAgo * hour).toISOString()

const size = (
  volumeName: string,
  state: PlatformVolumeSize['state'],
  bytes: number | null,
  hoursAgo = 2
): PlatformVolumeSize => ({ volumeName, state, bytes, measuredAt: bytes === null ? null : at(hoursAgo) })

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
  device('rebroid-app-6a0d2f51-data', pixelId, 'Pixel 8 test', 'stale', 6.4 * 1024 ** 3, {
    containers: [{ id: 'a'.repeat(64), name: 'rebroid-app-6a0d2f51' }]
  }),
  device('rebroid-app-6a0d2f51-data-work', pixelId, 'Pixel 8 test', 'measured', 812 * 1024 ** 2, { profile: 'work' }),
  device('rebroid-app-1c9e7b42-data', tabletId, 'Tablet checkout', 'measured', 2.1 * 1024 ** 3),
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
      volume.size.state === 'measured' && volume.name.includes('3f1c9a52')
        ? volume
        : { ...volume, size: { ...volume.size, state: 'unavailable' as const } }
    )
  }
  return volumes
}

export const RuntimeVolumesPreview = ({ state }: { state: RuntimeVolumesPreviewState }) => {
  const gridQuery: PlatformVolumesGridQuery =
    state === 'removed' ? { ownership: 'managed', deviceStatus: 'removed' } : { ownership: 'managed' }
  return (
    <RuntimeVolumesPageClient
      volumesGrid={platformVolumesGridResult(volumesFor(state), gridQuery)}
      gridQuery={gridQuery}
    />
  )
}
