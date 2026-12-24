import { formatBytes } from '@/lib/format-bytes'
import { isLocalDockerHost } from '@/shared/model/platform/docker-host'
import { resourceMachineHref } from '@/shared/model/platform/resource-machine'
import { pagePath } from '@/shared/navigation/path'
import { buildPlatformGridHref } from './runtime-grid-query-utils'
import type { PlatformTranslator } from './platform-translator'
import type { Locale } from '@/i18n/locales'
import type {
  DockerResourceRef,
  OnDockerHost,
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
  buildPlatformGridHref({ basePath: pagePath('/admin/docker/volumes'), gridQuery, patch })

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

export const volumeSizeSummary = (
  { bytes, measuredAt, state, failure }: PlatformVolumeSize,
  locale?: Locale
): {
  value: string | null
  status: VolumeSizeStatus
  measuredAt: string | null
  failureReason: string | null
} => {
  const statuses = sizeStatuses[state]
  return {
    value: bytes === null ? null : formatBytes(bytes, { locale }),
    status: bytes === null ? statuses.unsized : statuses.sized,
    measuredAt: bytes === null ? null : measuredAt,
    failureReason: failure?.reason ?? null
  }
}

/** What names a volume in an action: Docker knows it by its name, on one host. */
export const volumeRef = ({ hostId, name }: { hostId: string; name: string }): DockerResourceRef => ({
  hostId,
  id: name
})

/** The volume's own page on its host. */
export const volumeHref = ({ hostId, name }: { hostId: string; name: string }) =>
  pagePath('/admin/docker/volumes/[hostId]/[name]', { hostId, name })

/** The volumes whose sizes can be measured: only those of Rebroid's own host. */
export const measurableVolumes = <T extends { hostId: string }>(volumes: readonly T[]) =>
  volumes.filter(volume => isLocalDockerHost(volume.hostId))

/** Volumes that have never been measured, so the page can say how to measure them. */
export const unmeasuredVolumeNames = (volumes: OnDockerHost<Pick<PlatformVolume, 'name' | 'size'>>[]) =>
  measurableVolumes(volumes)
    .filter(volume => volume.size.bytes === null && volume.size.state === 'unknown')
    .map(volume => volume.name)

export type VolumeRemovalBlock = { reason: 'deviceData' } | { reason: 'mounted'; containers: number }

/**
 * Why Rebroid will not remove a volume, or null when it can. The orchestrator
 * enforces these rules too, and also refuses a volume while its size is being
 * measured or when it belongs to another Rebroid installation.
 */
export const volumeRemovalBlock = (
  volume: Pick<PlatformVolume, 'managed' | 'applicationId' | 'orphaned' | 'containers'>
): VolumeRemovalBlock | null => {
  if (volume.managed && volume.applicationId && !volume.orphaned) return { reason: 'deviceData' }
  if (volume.containers.length > 0) return { reason: 'mounted', containers: volume.containers.length }
  return null
}

/** The sentence that explains a `volumeRemovalBlock`, or null when the volume can be removed. */
export const volumeRemovalBlocker = (
  t: PlatformTranslator,
  volume: Pick<PlatformVolume, 'managed' | 'applicationId' | 'orphaned' | 'containers'>
) => {
  const block = volumeRemovalBlock(volume)
  if (!block) return null
  return block.reason === 'deviceData'
    ? t('volumes.blocker.deviceData')
    : t('volumes.blocker.mounted', { count: block.containers })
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

/** The machine that owns the volume, while it still exists. */
export const volumeDeviceHref = (volume: Pick<PlatformVolume, 'applicationId' | 'labels' | 'orphaned'>) =>
  volume.applicationId && !volume.orphaned ? resourceMachineHref(volume.labels, volume.applicationId) : undefined

/** Progress of the running measurement; `peak` is the most volumes seen waiting at once. */
export const volumeMeasurementProgress = (t: PlatformTranslator, left: number, peak: number) => {
  if (left === 0) return { description: t('volumes.measure.starting'), percent: null }
  const total = Math.max(left, peak)
  return {
    description: t('volumes.measure.left', { count: left }),
    percent: total > left ? ((total - left) / total) * 100 : null
  }
}

/** Counts volumes whose device was removed and the bytes they hold. Null when there are none. */
export const orphanedVolumesNotice = ({ orphanedCount, orphanedBytes }: PlatformVolumesGridResult['summary']) => {
  if (orphanedCount === 0) return null
  return { count: orphanedCount, bytes: orphanedBytes > 0 ? orphanedBytes : null }
}

/** Sizes that cannot be measured because no helper image is available. */
export const hasUnavailableVolumeSizes = (volumes: OnDockerHost<Pick<PlatformVolume, 'size'>>[]) =>
  measurableVolumes(volumes).some(volume => volume.size.state === 'unavailable')
