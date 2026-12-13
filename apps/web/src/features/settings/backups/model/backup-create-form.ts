import {
  backupPassphraseMinLength,
  isTooShortBackupPassphrase,
  type BackupEstimate,
  type BackupOptions
} from '@/shared/contracts/backups'

export interface BackupCreateForm {
  includeDeviceData: boolean
  skipUserFiles: boolean
  profiles: BackupOptions['profiles']
  deviceSelection: 'all' | 'chosen'
  deviceIds: string[]
  runningDevices: BackupOptions['runningDevices']
  includeApks: boolean
  includeExternalAdbKey: boolean
  passphrase: string
  passphraseConfirmation: string
}

export type BackupCreateFormErrors = Partial<
  Record<'passphrase' | 'passphraseConfirmation' | 'devices' | 'space', string>
>

export const defaultBackupCreateForm: BackupCreateForm = {
  includeDeviceData: false,
  skipUserFiles: true,
  profiles: 'all',
  deviceSelection: 'all',
  deviceIds: [],
  runningDevices: 'skip',
  includeApks: true,
  includeExternalAdbKey: false,
  passphrase: '',
  passphraseConfirmation: ''
}

const choosesDevices = (form: BackupCreateForm) => form.includeDeviceData && form.deviceSelection === 'chosen'

export const backupOptionsFromForm = (form: BackupCreateForm): BackupOptions => ({
  includeDeviceData: form.includeDeviceData,
  skipUserFiles: form.skipUserFiles,
  profiles: form.profiles,
  deviceIds: choosesDevices(form) ? form.deviceIds : null,
  runningDevices: form.runningDevices,
  includeApks: form.includeApks,
  includeExternalAdbKey: form.includeExternalAdbKey
})

/** Problems that stop the backup from starting. An estimate still loading is not a problem. */
export const backupCreateFormErrors = (
  form: BackupCreateForm,
  estimate: BackupEstimate | null
): BackupCreateFormErrors => {
  const errors: BackupCreateFormErrors = {}
  // The passphrase is optional; without one the keys are stored unprotected.
  if (isTooShortBackupPassphrase(form.passphrase))
    errors.passphrase = `Use at least ${backupPassphraseMinLength} characters.`
  else if (form.passphraseConfirmation !== form.passphrase)
    errors.passphraseConfirmation = 'The passphrases do not match.'
  if (choosesDevices(form) && form.deviceIds.length === 0) errors.devices = 'Choose at least one device.'
  if (estimate && !estimate.fits)
    errors.space = 'This backup will not fit in the backups directory. Free some space or include less.'
  return errors
}

const nameList = (names: string[]) => {
  const shown = names.length > 4 ? names.slice(0, 3) : names
  const rest = names.length - shown.length
  if (rest > 0) return `${shown.join(', ')} and ${rest} more`
  return shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}` : (shown[0] ?? '')
}

/** What happens to the devices in the backup that run now, by name. Null until the estimate lists the devices. */
export const runningDevicesNote = (form: BackupCreateForm, estimate: BackupEstimate | null) => {
  if (!estimate) return null
  const running = estimate.devices
    .filter(device => device.status === 'running')
    .filter(device => !choosesDevices(form) || form.deviceIds.includes(device.id))
    .map(device => device.name)
  if (running.length === 0) return 'No device in this backup is running.'
  const one = running.length === 1
  const names = nameList(running)
  if (form.runningDevices === 'stop')
    return `${names} ${one ? 'stops' : 'stop'} once ${one ? 'its' : 'their'} running work finishes, and ${one ? 'starts' : 'start'} again when ${one ? 'its' : 'their'} data is copied.`
  return `${names} ${one ? 'is' : 'are'} running, so ${one ? 'its' : 'their'} data is left out. Stop ${one ? 'it' : 'them'} first to include it.`
}
