import { createTranslator } from 'next-intl'
import { describe, expect, it } from 'vitest'
import { loadMessages } from '@/i18n/load-messages'
import { backupCreateFormErrors, defaultBackupCreateForm, type BackupCreateForm } from './backup-create-form'
import type { BackupEstimate } from '@/shared/contracts/backups'

const passphrase = 'correct horse battery'
const valid: BackupCreateForm = {
  ...defaultBackupCreateForm,
  encrypt: true,
  passphrase,
  passphraseConfirmation: passphrase
}
const fits: BackupEstimate = {
  estimatedBytes: 10,
  freeBytes: 100,
  fits: true,
  configurationBytes: 10,
  uploads: { count: 0, sizeBytes: 0 }
}

const t = createTranslator({ locale: 'en', messages: loadMessages('en'), namespace: 'settingsBackups' })

describe('backup create form', () => {
  it('refuses a backup that will not fit in the backups directory', () => {
    expect(backupCreateFormErrors(t, valid, { ...fits, fits: false })).toEqual({
      space: 'This backup will not fit in the backups directory. Free some space or leave out the uploaded files.'
    })
  })

  it('asks for a passphrase only while the backup is encrypted', () => {
    const empty = { ...valid, passphrase: '', passphraseConfirmation: '' }
    expect(backupCreateFormErrors(t, empty, fits)).toHaveProperty('passphrase')
    expect(backupCreateFormErrors(t, { ...empty, encrypt: false }, fits)).toEqual({})
  })
})
