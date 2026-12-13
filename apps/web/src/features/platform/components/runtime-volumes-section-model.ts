import { formatPlatformBytes } from '@/shared/ui/platform/platform-detail-parts'
import { buildPlatformGridHref } from './runtime-grid-query-utils'
import type { PlatformVolume, PlatformVolumeSize, PlatformVolumesGridQuery } from '@/shared/contracts/platform'

type VolumesGridHrefInput = {
  gridQuery: PlatformVolumesGridQuery
  patch: Partial<PlatformVolumesGridQuery>
}

export const buildVolumesGridHref = ({ gridQuery, patch }: VolumesGridHrefInput) =>
  buildPlatformGridHref({ basePath: '/runtime/volumes', gridQuery, patch })

/**
 * - `current`: measured within the cache lifetime.
 * - `stale`: an older estimate that is not being refreshed.
 * - `updating`: an older estimate while a new measurement is queued or running.
 * - `pending`: the first measurement is queued or running.
 * - `unmeasured`: never measured and nothing queued, for example when the engine cannot size it.
 */
type VolumeSizeStatus = 'current' | 'stale' | 'updating' | 'pending' | 'unmeasured'

export const volumeSizeSummary = ({
  bytes,
  measuredAt,
  state
}: PlatformVolumeSize): { value: string | null; status: VolumeSizeStatus; measuredAt: string | null } => {
  if (bytes === null) return { value: null, status: state === 'measuring' ? 'pending' : 'unmeasured', measuredAt: null }
  const statuses = { measured: 'current', stale: 'stale', measuring: 'updating', unknown: 'stale' } as const
  return { value: formatPlatformBytes(bytes), status: statuses[state], measuredAt }
}

/** The device that owns the volume, while it still exists. */
export const volumeDeviceHref = (volume: Pick<PlatformVolume, 'applicationId' | 'orphaned'>) =>
  volume.applicationId && !volume.orphaned ? `/devices/${encodeURIComponent(volume.applicationId)}` : undefined

export const hasPendingVolumeSizes = (volumes: Pick<PlatformVolume, 'size'>[]) =>
  volumes.some(volume => volume.size.state === 'measuring')
