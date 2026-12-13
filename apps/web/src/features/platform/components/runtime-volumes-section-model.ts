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
 * - `current`: measured, and nothing has written to the volume since.
 * - `stale`: an older estimate that is not being refreshed, for example while a running device writes the volume.
 * - `updating`: an older estimate while a new measurement is queued or running.
 * - `pending`: the first measurement is queued or running.
 * - `unavailable`: needs measuring, but no helper image is available to measure with.
 * - `unmeasured`: never measured and nothing queued, for example when the helper could not read it.
 */
type VolumeSizeStatus = 'current' | 'stale' | 'updating' | 'pending' | 'unavailable' | 'unmeasured'

const unsizedStatus = (state: PlatformVolumeSize['state']): VolumeSizeStatus => {
  if (state === 'measuring') return 'pending'
  if (state === 'unavailable') return 'unavailable'
  return 'unmeasured'
}

export const volumeSizeSummary = ({
  bytes,
  measuredAt,
  state
}: PlatformVolumeSize): { value: string | null; status: VolumeSizeStatus; measuredAt: string | null } => {
  if (bytes === null) return { value: null, status: unsizedStatus(state), measuredAt: null }
  const statuses = {
    measured: 'current',
    stale: 'stale',
    measuring: 'updating',
    unavailable: 'unavailable',
    unknown: 'stale'
  } as const
  return { value: formatPlatformBytes(bytes), status: statuses[state], measuredAt }
}

/** The device that owns the volume, while it still exists. */
export const volumeDeviceHref = (volume: Pick<PlatformVolume, 'applicationId' | 'orphaned'>) =>
  volume.applicationId && !volume.orphaned ? `/devices/${encodeURIComponent(volume.applicationId)}` : undefined

export const hasPendingVolumeSizes = (volumes: Pick<PlatformVolume, 'size'>[]) =>
  volumes.some(volume => volume.size.state === 'measuring')

/** Sizes that need measuring while no helper image can measure them. */
export const hasUnavailableVolumeSizes = (volumes: Pick<PlatformVolume, 'size'>[]) =>
  volumes.some(volume => volume.size.state === 'unavailable')
