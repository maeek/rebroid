import { backupPassphraseMinLength, type BackupEstimate, type BackupOptions } from '@/shared/contracts/backups'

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
  if (form.passphrase.length < backupPassphraseMinLength)
    errors.passphrase = `Use at least ${backupPassphraseMinLength} characters.`
  else if (form.passphraseConfirmation !== form.passphrase)
    errors.passphraseConfirmation = 'The passphrases do not match.'
  if (choosesDevices(form) && form.deviceIds.length === 0) errors.devices = 'Choose at least one device.'
  if (estimate && !estimate.fits)
    errors.space = 'This backup will not fit in the backups directory. Free some space or include less.'
  return errors
}
