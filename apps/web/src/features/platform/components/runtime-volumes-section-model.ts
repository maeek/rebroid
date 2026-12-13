import { formatPlatformBytes } from '@/shared/ui/platform/platform-detail-parts'
import { buildPlatformGridHref } from './runtime-grid-query-utils'
import type {
  PlatformVolume,
  PlatformVolumeSize,
  PlatformVolumesGridQuery,
  PlatformVolumesGridResult
} from '@/shared/contracts/platform'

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

/** Progress of the running measurement; `peak` is the most volumes seen waiting at once. */
export const volumeMeasurementProgress = (left: number, peak: number) => {
  if (left === 0) return { description: 'Starting the measurement…', percent: null }
  const total = Math.max(left, peak)
  return {
    description: `${left} volume${left === 1 ? '' : 's'} left. Sizes fill in as each batch finishes.`,
    percent: total > left ? ((total - left) / total) * 100 : null
  }
}

/** Counts volumes whose device was removed and what they hold. Null when there are none. */
export const orphanedVolumesNotice = ({ orphanedCount, orphanedBytes }: PlatformVolumesGridResult['summary']) => {
  if (orphanedCount === 0) return null
  return {
    title:
      orphanedCount === 1
        ? '1 volume belongs to a removed device'
        : `${orphanedCount} volumes belong to removed devices`,
    size: orphanedBytes > 0 ? formatPlatformBytes(orphanedBytes) : null
  }
}

/** Sizes that need measuring while no helper image can measure them. */
export const hasUnavailableVolumeSizes = (volumes: Pick<PlatformVolume, 'size'>[]) =>
  volumes.some(volume => volume.size.state === 'unavailable')
