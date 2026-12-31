import type { Formatters } from '@/lib/formatters'
import type {
  RestorePreflightError,
  RestorePreflightProgress,
  RestorePreflightReport,
  RestoreResult
} from '@/shared/contracts/backups'
import type { useFormatter, useTranslations } from 'next-intl'

/** The translator for the Backups settings copy. */
export type BackupsTranslator = ReturnType<typeof useTranslations<'settingsBackups'>>

type ListFormatter = Pick<ReturnType<typeof useFormatter>, 'list'>

export interface RestorePreflightFailure {
  title: string
  description: string
  /** The passphrase was wrong, so the user can fix it and check again. */
  retryPassphrase?: true
}

const authored = {
  archive_invalid: 'archiveInvalid',
  unknown_format: 'unknownFormat',
  checksum_mismatch: 'checksumMismatch',
  insufficient_space: 'insufficientSpace',
  keyring_mismatch: 'keyringMismatch',
  preparer_failed: 'preparerFailed'
} as const

const failureFor = (t: BackupsTranslator, key: (typeof authored)[keyof typeof authored] | 'generic') => ({
  title: t(`check.failed.${key}.title`),
  description: t(`check.failed.${key}.description`)
})

const isAuthoredCode = (code: string): code is keyof typeof authored => Object.hasOwn(authored, code)

/** Console wording for a failed restore check. Raw failure messages stay out of the console. */
export const restorePreflightFailure = (
  t: BackupsTranslator,
  error: RestorePreflightError | undefined
): RestorePreflightFailure => {
  if (!error) return failureFor(t, 'generic')
  if (error.code === 'passphrase_required')
    return {
      title: t('check.failed.passphraseRequired.title'),
      description: t('check.failed.passphraseRequired.description'),
      retryPassphrase: true
    }
  if (error.code === 'wrong_passphrase')
    return {
      title: t('check.failed.wrongPassphrase.title'),
      description: t('check.failed.wrongPassphrase.description'),
      retryPassphrase: true
    }
  if (error.code === 'backup_newer') {
    const version = error.details?.requiredVersion
    return {
      title: t('check.failed.backupNewer.title'),
      description:
        typeof version === 'string' && version.trim()
          ? t('check.failed.backupNewer.description', { version: version.trim() })
          : t('check.failed.backupNewer.descriptionUnknown')
    }
  }
  // Authored by the orchestrator for operators; it names environment variables, never their values.
  if (error.code === 'environment_keys')
    return {
      title: t('check.failed.environmentKeys.title'),
      description: error.message.trim() || t('check.failed.generic.description')
    }
  return failureFor(t, isAuthoredCode(error.code) ? authored[error.code] : 'generic')
}

/** What a running restore check is doing. Only reading every file takes long, so only it has a percentage. */
export const restoreCheckProgress = (
  t: BackupsTranslator,
  bytes: Formatters['bytes'],
  progress: RestorePreflightProgress | undefined
) => {
  const phase = progress?.phase ?? 'starting'
  const total = progress?.totalBytes ?? null
  const measured = phase === 'verifying' && total !== null && total > 0 && progress !== undefined
  return {
    label: t(`check.phase.${phase}`),
    percent: measured ? Math.min(100, Math.floor((progress.bytesVerified / total) * 100)) : null,
    detail: measured
      ? t('check.detail', {
          verified: bytes(progress.bytesVerified, { precision: 'compact' }),
          total: bytes(total, { precision: 'compact' })
        })
      : null
  }
}

/** A backup or restore time, the same on the server and in every browser. */
/** The backup's creation time in the reader's language and time zone. */
export const formatBackupTime = (value: string, formatters: Formatters) => formatters.dateTime(value)

/** Only a backup of an older release may hold device data. The choices about it are for those alone. */
export const holdsDeviceData = ({ devices, space }: RestorePreflightReport) =>
  space.restoredVolumeBytes > 0 || devices.some(({ dataIncluded }) => dataIncluded)

/** Whether the restore fits on the Docker volume filesystem with the chosen device data option. */
export const restoreFits = (space: RestorePreflightReport['space'], keepCurrentDeviceData: boolean) =>
  keepCurrentDeviceData ? space.fitsKeepingCurrentDeviceData : space.fitsDiscardingCurrentDeviceData

/** Bytes the restore writes to the Docker volume filesystem, at least: restored device data is measured compressed. */
export const restoreSpaceNeeded = (space: RestorePreflightReport['space'], keepCurrentDeviceData: boolean) =>
  space.restoredVolumeBytes + (keepCurrentDeviceData ? (space.currentDeviceDataBytes ?? 0) : 0)

/**
 * What keeps a restore from fitting: device data on the Docker volume filesystem, or the current files and
 * APKs it copies into the backups and uploads directories. Null when it fits.
 */
export const restoreSpaceShortfall = (
  space: RestorePreflightReport['space'],
  keepCurrentDeviceData: boolean
): 'device_data' | 'files' | null => {
  if (restoreFits(space, keepCurrentDeviceData)) return null
  const deviceDataFits =
    space.volumesFreeBytes === null || restoreSpaceNeeded(space, keepCurrentDeviceData) <= space.volumesFreeBytes
  return deviceDataFits ? 'files' : 'device_data'
}

type EgressRouteWarning = NonNullable<RestoreResult['warnings']['egressRoutes']>[number]

/** A device that keeps its egress gateway through a restore has no internet until the gateway's container runs here. */
export const egressRouteWarning = (t: BackupsTranslator, route: EgressRouteWarning, when: 'before' | 'after') =>
  t(`restoreResult.egressRoute.${when}`, {
    name: route.name,
    gateway: route.gatewayName,
    container: route.containerName
  })

const nameList = (t: BackupsTranslator, format: ListFormatter, names: readonly string[]) =>
  names.length > 4
    ? t('restoreResult.namesAndMore', { names: names.slice(0, 3).join(', '), count: names.length - 3 })
    : format.list(names)

/** The machines that come back without their files, in one line, or none when there are no such machines. */
export const startsEmptyWarning = (
  t: BackupsTranslator,
  format: ListFormatter,
  machines: RestoreResult['warnings']['startsEmpty']
) =>
  machines?.length
    ? [
        t('restoreResult.startsEmpty', {
          names: nameList(
            t,
            format,
            machines.map(({ name }) => name)
          ),
          count: machines.length
        })
      ]
    : []

/** The GPU that the restored Android settings use and this server lacks, in one line, or none. */
export const missingGpuWarning = (t: BackupsTranslator, device: RestoreResult['warnings']['missingRenderDevice']) =>
  device ? [t('restoreResult.missingGpu', { device })] : []

/** What still needs attention after a restore, one line each. */
export const restoreResultWarnings = (t: BackupsTranslator, format: ListFormatter, result: RestoreResult) => {
  const { warnings } = result
  const lines: string[] = []
  if (warnings.apiTokens > 0) lines.push(t('restoreResult.warnings.apiTokens', { count: warnings.apiTokens }))
  for (const device of warnings.imagesToRebuild)
    lines.push(t('restoreResult.warnings.imageRebuild', { name: device.name, image: device.image }))
  for (const device of warnings.skippedDevices)
    lines.push(t('restoreResult.warnings.skippedDevice', { name: device.name, message: device.message }))
  for (const device of warnings.reattachDevices) lines.push(t('restoreResult.warnings.reattach', { name: device.name }))
  for (const route of warnings.egressRoutes ?? []) lines.push(egressRouteWarning(t, route, 'after'))
  for (const host of warnings.agentHosts ?? []) lines.push(t('restoreResult.agentHost', { name: host.name }))
  lines.push(...missingGpuWarning(t, warnings.missingRenderDevice))
  lines.push(...startsEmptyWarning(t, format, warnings.startsEmpty))
  for (const volume of warnings.untrackedVolumes) lines.push(t('restoreResult.warnings.untrackedVolume', { volume }))
  if (result.status === 'succeeded' && !result.deviceDataRollbackAvailable)
    lines.push(t('restoreResult.warnings.noRollback'))
  return lines
}
