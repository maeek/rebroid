import { backupPassphraseMinLength, isTooShortBackupPassphrase, type BackupEstimate } from '@/shared/contracts/backups'
import type { BackupsTranslator } from './restore-presentation'

export interface BackupCreateForm {
  includeUploads: boolean
  /** Off, whatever is still in the passphrase fields is not used. */
  encrypt: boolean
  passphrase: string
  passphraseConfirmation: string
}

export type BackupCreateFormErrors = Partial<Record<'passphrase' | 'passphraseConfirmation' | 'space', string>>

export const defaultBackupCreateForm: BackupCreateForm = {
  includeUploads: true,
  encrypt: false,
  passphrase: '',
  passphraseConfirmation: ''
}

/** Problems that stop the backup from starting. An estimate still loading is not a problem. */
export const backupCreateFormErrors = (
  t: BackupsTranslator,
  form: BackupCreateForm,
  estimate: BackupEstimate | null
): BackupCreateFormErrors => {
  const errors: BackupCreateFormErrors = {}
  if (form.encrypt) {
    if (!form.passphrase || isTooShortBackupPassphrase(form.passphrase))
      errors.passphrase = t('createForm.errors.passphraseTooShort', { minimum: backupPassphraseMinLength })
    else if (form.passphraseConfirmation !== form.passphrase)
      errors.passphraseConfirmation = t('createForm.errors.passphraseMismatch')
  }
  if (estimate && !estimate.fits) errors.space = t('createForm.errors.space')
  return errors
}
