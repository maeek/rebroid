import { describe, expect, it } from 'vitest'
import {
  backupCreateFormErrors,
  backupOptionsFromForm,
  defaultBackupCreateForm,
  type BackupCreateForm
} from './backup-create-form'
import type { BackupEstimate } from '@/shared/contracts/backups'

const passphrase = 'correct horse battery'
const valid: BackupCreateForm = { ...defaultBackupCreateForm, passphrase, passphraseConfirmation: passphrase }
const fits: BackupEstimate = { estimatedBytes: 10, freeBytes: 100, fits: true, devices: [] }

describe('backup create form', () => {
  it('starts with the documented defaults: no device data, APKs included, no external ADB key', () => {
    expect(backupOptionsFromForm(defaultBackupCreateForm)).toEqual({
      includeDeviceData: false,
      skipUserFiles: true,
      profiles: 'all',
      deviceIds: null,
      runningDevices: 'skip',
      includeApks: true,
      includeExternalAdbKey: false
    })
  })

  it('accepts a long enough, confirmed passphrase when the backup fits', () => {
    expect(backupCreateFormErrors(valid, fits)).toEqual({})
  })

  it('requires a passphrase of at least 12 characters and a matching confirmation', () => {
    expect(backupCreateFormErrors({ ...valid, passphrase: 'short', passphraseConfirmation: 'short' }, fits)).toEqual({
      passphrase: 'Use at least 12 characters.'
    })
    expect(backupCreateFormErrors({ ...valid, passphraseConfirmation: 'something else' }, fits)).toEqual({
      passphraseConfirmation: 'The passphrases do not match.'
    })
  })

  it('refuses a backup that will not fit in the backups directory', () => {
    expect(backupCreateFormErrors(valid, { ...fits, fits: false })).toEqual({
      space: 'This backup will not fit in the backups directory. Free some space or include less.'
    })
  })

  it('needs at least one device when only chosen devices are included', () => {
    const chosen = { ...valid, includeDeviceData: true, deviceSelection: 'chosen' as const }
    expect(backupCreateFormErrors({ ...chosen, deviceIds: [] }, fits)).toEqual({
      devices: 'Choose at least one device.'
    })
    expect(backupCreateFormErrors({ ...chosen, deviceIds: ['a'] }, fits)).toEqual({})
    // Without device data the device choice does not matter.
    expect(backupCreateFormErrors({ ...chosen, includeDeviceData: false, deviceIds: [] }, fits)).toEqual({})
  })

  it('sends chosen devices only with device data, and every device otherwise', () => {
    const chosen: BackupCreateForm = {
      ...valid,
      includeDeviceData: true,
      skipUserFiles: false,
      profiles: 'active',
      deviceSelection: 'chosen',
      deviceIds: ['b', 'a'],
      runningDevices: 'stop'
    }
    expect(backupOptionsFromForm(chosen)).toMatchObject({
      includeDeviceData: true,
      skipUserFiles: false,
      profiles: 'active',
      deviceIds: ['b', 'a'],
      runningDevices: 'stop'
    })
    expect(backupOptionsFromForm({ ...chosen, deviceSelection: 'all' }).deviceIds).toBeNull()
    expect(backupOptionsFromForm({ ...chosen, includeDeviceData: false }).deviceIds).toBeNull()
  })
})
