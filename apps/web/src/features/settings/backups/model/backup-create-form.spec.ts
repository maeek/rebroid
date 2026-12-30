import { createTranslator } from 'next-intl'
import { describe, expect, it } from 'vitest'
import { loadMessages } from '@/i18n/load-messages'
import { backupCreateFormErrors, defaultBackupCreateForm, type BackupCreateForm } from './backup-create-form'
import type { BackupEstimate } from '@/shared/contracts/backups'

const passphrase = 'correct horse battery'
const valid: BackupCreateForm = { ...defaultBackupCreateForm, passphrase, passphraseConfirmation: passphrase }
const fits: BackupEstimate = {
  estimatedBytes: 10,
  freeBytes: 100,
  fits: true,
  configurationBytes: 10,
  uploads: { count: 0, sizeBytes: 0 }
}

const t = createTranslator({ locale: 'en', messages: loadMessages('en'), namespace: 'settingsBackups' })

describe('backup create form', () => {
  it('includes the uploads unless the administrator leaves them out', () => {
    expect(defaultBackupCreateForm.includeUploads).toBe(true)
  })

  it('accepts a long enough, confirmed passphrase when the backup fits', () => {
    expect(backupCreateFormErrors(t, valid, fits)).toEqual({})
  })

  it('requires a passphrase of at least 12 characters and a matching confirmation', () => {
    expect(backupCreateFormErrors(t, { ...valid, passphrase: 'short', passphraseConfirmation: 'short' }, fits)).toEqual(
      {
        passphrase: 'Use at least 12 characters.'
      }
    )
    expect(backupCreateFormErrors(t, { ...valid, passphraseConfirmation: 'something else' }, fits)).toEqual({
      passphraseConfirmation: 'The passphrases do not match.'
    })
  })

  it('accepts no passphrase, but still checks a typed confirmation', () => {
    expect(backupCreateFormErrors(t, { ...valid, passphrase: '', passphraseConfirmation: '' }, fits)).toEqual({})
    expect(backupCreateFormErrors(t, { ...valid, passphrase: '', passphraseConfirmation: 'stray' }, fits)).toEqual({
      passphraseConfirmation: 'The passphrases do not match.'
    })
  })

  it('refuses a backup that will not fit in the backups directory', () => {
    expect(backupCreateFormErrors(t, valid, { ...fits, fits: false })).toEqual({
      space: 'This backup will not fit in the backups directory. Free some space or leave out the uploaded files.'
    })
  })
})
