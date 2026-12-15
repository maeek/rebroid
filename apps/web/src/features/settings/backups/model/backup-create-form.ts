import {
  backupPassphraseMinLength,
  isTooShortBackupPassphrase,
  type BackupEstimate,
  type BackupOptions
} from '@/shared/contracts/backups'
import type { BackupsTranslator } from './restore-presentation'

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
  t: BackupsTranslator,
  form: BackupCreateForm,
  estimate: BackupEstimate | null
): BackupCreateFormErrors => {
  const errors: BackupCreateFormErrors = {}
  // The passphrase is optional; without one the keys are stored unprotected.
  if (isTooShortBackupPassphrase(form.passphrase))
    errors.passphrase = t('createForm.errors.passphraseTooShort', { minimum: backupPassphraseMinLength })
  else if (form.passphraseConfirmation !== form.passphrase)
    errors.passphraseConfirmation = t('createForm.errors.passphraseMismatch')
  if (choosesDevices(form) && form.deviceIds.length === 0) errors.devices = t('createForm.errors.noDevices')
  if (estimate && !estimate.fits) errors.space = t('createForm.errors.space')
  return errors
}

const nameList = (t: BackupsTranslator, names: string[]) => {
  const shown = names.length > 4 ? names.slice(0, 3) : names
  const rest = names.length - shown.length
  if (rest > 0) return t('createForm.names.andMore', { names: shown.join(', '), count: rest })
  return shown.length > 1
    ? t('createForm.names.and', { names: shown.slice(0, -1).join(', '), last: shown.at(-1) ?? '' })
    : (shown[0] ?? '')
}

/** What happens to the devices in the backup that run now, by name. Null until the estimate lists the devices. */
export const runningDevicesNote = (t: BackupsTranslator, form: BackupCreateForm, estimate: BackupEstimate | null) => {
  if (!estimate) return null
  const running = estimate.devices
    .filter(device => device.status === 'running')
    .filter(device => !choosesDevices(form) || form.deviceIds.includes(device.id))
    .map(device => device.name)
  if (running.length === 0) return t('createForm.running.none')
  const values = { names: nameList(t, running), count: running.length }
  return form.runningDevices === 'stop' ? t('createForm.running.stop', values) : t('createForm.running.skip', values)
}
