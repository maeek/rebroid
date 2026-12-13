import { formatUtcDate, formatUtcTime } from '@/lib/format'
import { formatBytes } from '@/lib/format-bytes'
import type {
  RestorePreflightError,
  RestorePreflightProgress,
  RestorePreflightReport,
  RestoreResult
} from '@/shared/contracts/backups'

export interface RestorePreflightFailure {
  title: string
  description: string
  /** The passphrase was wrong, so the user can fix it and check again. */
  retryPassphrase?: true
}

const generic: RestorePreflightFailure = {
  title: 'Could not check the backup',
  description: 'Rebroid could not check this backup. Nothing was changed. Check the orchestrator logs, then try again.'
}

const authored: Record<string, RestorePreflightFailure> = {
  archive_invalid: { title: 'Backup is damaged', description: 'The file is not a readable Rebroid backup.' },
  unknown_format: {
    title: 'Unknown backup format',
    description: 'This Rebroid cannot read the format of this backup. Update Rebroid, then try again.'
  },
  checksum_mismatch: {
    title: 'Backup is damaged',
    description: 'A file in the backup does not match its checksum. Copy the backup again, then retry.'
  },
  insufficient_space: {
    title: 'Not enough space',
    description: 'There is not enough free space in the backups directory to check this backup.'
  },
  preparer_failed: {
    title: 'Backup cannot be prepared',
    description: "The backup's databases could not be upgraded for this Rebroid. Check the orchestrator logs."
  }
}

/** Console wording for a failed restore check. Raw failure messages stay out of the console. */
export const restorePreflightFailure = (error: RestorePreflightError | undefined): RestorePreflightFailure => {
  if (!error) return generic
  if (error.code === 'passphrase_required')
    return {
      title: 'Passphrase needed',
      description: 'This backup is protected by a passphrase. Enter it and check again.',
      retryPassphrase: true
    }
  if (error.code === 'wrong_passphrase')
    return {
      title: 'Wrong passphrase',
      description: 'The passphrase does not open this backup. Check it and try again.',
      retryPassphrase: true
    }
  if (error.code === 'backup_newer') {
    const version = error.details?.requiredVersion
    const target = typeof version === 'string' && version.trim() ? version.trim() : 'the version that made it'
    return {
      title: 'Backup is newer than this Rebroid',
      description:
        'This backup was made by a newer Rebroid. ' + `Update this instance to ${target} or later, then restore it.`
    }
  }
  // Authored by the orchestrator for operators; it names environment variables, never their values.
  if (error.code === 'environment_keys')
    return { title: 'Keys are set in the environment', description: error.message.trim() || generic.description }
  return authored[error.code] ?? generic
}

const checkPhaseLabels: Record<RestorePreflightProgress['phase'], string> = {
  starting: 'Starting the check',
  opening_secrets: 'Opening the backup with the passphrase',
  checking_compatibility: 'Checking that this Rebroid can restore it',
  verifying: 'Checking every file in the backup',
  preparing_web: 'Preparing a copy of the accounts database',
  preparing_orchestrator: 'Preparing a copy of the devices and workflows database',
  recording: 'Saving the checked files',
  reporting: 'Comparing the backup with this instance'
}

/** What a running restore check is doing. Only reading every file takes long, so only it has a percentage. */
export const restoreCheckProgress = (progress: RestorePreflightProgress | undefined) => {
  const phase = progress?.phase ?? 'starting'
  const total = progress?.totalBytes ?? null
  const measured = phase === 'verifying' && total !== null && total > 0 && progress !== undefined
  return {
    label: checkPhaseLabels[phase],
    percent: measured ? Math.min(100, Math.floor((progress.bytesVerified / total) * 100)) : null,
    detail: measured
      ? `${formatBytes(progress.bytesVerified, { precision: 'compact' })} of ${formatBytes(total, { precision: 'compact' })} checked`
      : null
  }
}

/** A backup or restore time, the same on the server and in every browser. */
export const formatBackupTime = (value: string) => `${formatUtcDate(value)} ${formatUtcTime(value).slice(0, 5)} UTC`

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
export const egressRouteWarning = (route: EgressRouteWarning, when: 'before' | 'after') =>
  `${route.name} ${when === 'before' ? 'will stay' : 'stays'} on egress gateway ${route.gatewayName} and has no internet until container ${route.containerName} runs on this host.`

const plural = (count: number, one: string, many: string) => (count === 1 ? `1 ${one}` : `${count} ${many}`)

/** What still needs attention after a restore, one line each. */
export const restoreResultWarnings = (result: RestoreResult) => {
  const { warnings } = result
  const lines: string[] = []
  if (warnings.apiTokens > 0)
    lines.push(
      `${plural(warnings.apiTokens, 'API token', 'API tokens')} from the backup ${warnings.apiTokens === 1 ? 'is' : 'are'} valid again, including any revoked since it was made. Revoke the ones you no longer use.`
    )
  for (const device of warnings.imagesToRebuild)
    lines.push(`${device.name} needs its runtime image rebuilt (${device.image}).`)
  for (const device of warnings.skippedDevices) lines.push(`${device.name} was not in the backup: ${device.message}`)
  for (const device of warnings.reattachDevices) lines.push(`${device.name} must be attached again.`)
  for (const route of warnings.egressRoutes ?? []) lines.push(egressRouteWarning(route, 'after'))
  for (const volume of warnings.untrackedVolumes)
    lines.push(`Rebroid no longer tracks volume ${volume}. It was left in place.`)
  if (result.status === 'succeeded' && !result.deviceDataRollbackAvailable)
    lines.push('Device data was replaced without a copy, so it cannot be rolled back.')
  return lines
}
