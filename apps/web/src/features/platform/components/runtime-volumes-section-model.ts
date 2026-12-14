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
 * - `current`: measured at `measuredAt`; the volume may have changed since.
 * - `updating`: an older size while a new measurement is queued or running.
 * - `pending`: the first measurement is queued or running.
 * - `failed`: the last attempt failed; any older size is kept.
 * - `unavailable`: never measured, and no helper image is available to measure with.
 * - `unmeasured`: never measured. Rebroid measures only when asked or on a schedule.
 */
type VolumeSizeStatus = 'current' | 'updating' | 'pending' | 'failed' | 'unavailable' | 'unmeasured'

const sizeStatuses: Record<PlatformVolumeSize['state'], { sized: VolumeSizeStatus; unsized: VolumeSizeStatus }> = {
  measured: { sized: 'current', unsized: 'unmeasured' },
  measuring: { sized: 'updating', unsized: 'pending' },
  failed: { sized: 'failed', unsized: 'failed' },
  unavailable: { sized: 'current', unsized: 'unavailable' },
  unknown: { sized: 'current', unsized: 'unmeasured' }
}

export const volumeSizeSummary = ({
  bytes,
  measuredAt,
  state,
  failure
}: PlatformVolumeSize): {
  value: string | null
  status: VolumeSizeStatus
  measuredAt: string | null
  failureReason: string | null
} => {
  const statuses = sizeStatuses[state]
  return {
    value: bytes === null ? null : formatPlatformBytes(bytes),
    status: bytes === null ? statuses.unsized : statuses.sized,
    measuredAt: bytes === null ? null : measuredAt,
    failureReason: failure?.reason ?? null
  }
}

/** The volume's own page. */
export const volumeHref = (name: string) => `/runtime/volumes/${encodeURIComponent(name)}`

/** Volumes that have never been measured, so the page can say how to measure them. */
export const unmeasuredVolumeNames = (volumes: Pick<PlatformVolume, 'name' | 'size'>[]) =>
  volumes.filter(volume => volume.size.bytes === null && volume.size.state === 'unknown').map(volume => volume.name)

const mountingContainers = (count: number) => (count === 1 ? 'A container mounts' : `${count} containers mount`)

/**
 * Why Rebroid will not remove a volume, or null when it can. The orchestrator
 * enforces these rules too, and also refuses a volume while its size is being
 * measured or when it belongs to another Rebroid installation.
 */
export const volumeRemovalBlocker = (
  volume: Pick<PlatformVolume, 'managed' | 'applicationId' | 'orphaned' | 'containers'>
) => {
  if (volume.managed && volume.applicationId && !volume.orphaned) {
    return 'It holds data of an existing device. Remove the device or its profile instead.'
  }
  if (volume.containers.length > 0) {
    return `${mountingContainers(volume.containers.length)} it. Remove them first.`
  }
  return null
}

/** Most volumes one measurement request may name. */
const measureRequestLimit = 1000

/** Splits volume names into requests the orchestrator accepts. */
export const volumeNameBatches = (names: readonly string[]) => {
  const batches: string[][] = []
  for (let index = 0; index < names.length; index += measureRequestLimit) {
    batches.push(names.slice(index, index + measureRequestLimit))
  }
  return batches
}

/** The device that owns the volume, while it still exists. */
export const volumeDeviceHref = (volume: Pick<PlatformVolume, 'applicationId' | 'orphaned'>) =>
  volume.applicationId && !volume.orphaned ? `/devices/${encodeURIComponent(volume.applicationId)}` : undefined

/** Progress of the running measurement; `peak` is the most volumes seen waiting at once. */
export const volumeMeasurementProgress = (left: number, peak: number) => {
  if (left === 0) return { description: 'Starting the measurement…', percent: null }
  const total = Math.max(left, peak)
  return {
    description: `${left} volume${left === 1 ? '' : 's'} left. Sizes fill in as each batch finishes, and you can leave this page.`,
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

/** Sizes that cannot be measured because no helper image is available. */
export const hasUnavailableVolumeSizes = (volumes: Pick<PlatformVolume, 'size'>[]) =>
  volumes.some(volume => volume.size.state === 'unavailable')
