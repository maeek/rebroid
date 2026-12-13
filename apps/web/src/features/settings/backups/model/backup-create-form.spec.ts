import { describe, expect, it } from 'vitest'
import {
  backupCreateFormErrors,
  backupOptionsFromForm,
  defaultBackupCreateForm,
  runningDevicesNote,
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

  it('accepts no passphrase, but still checks a typed confirmation', () => {
    expect(backupCreateFormErrors({ ...valid, passphrase: '', passphraseConfirmation: '' }, fits)).toEqual({})
    expect(backupCreateFormErrors({ ...valid, passphrase: '', passphraseConfirmation: 'stray' }, fits)).toEqual({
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

describe('runningDevicesNote', () => {
  const devices = (statuses: Array<[string, 'running' | 'stopped']>): BackupEstimate => ({
    estimatedBytes: 0,
    freeBytes: null,
    fits: true,
    devices: statuses.map(([name, status]) => ({
      id: name.toLowerCase(),
      name,
      status,
      included: false,
      sizeBytes: null,
      measuredAt: null
    }))
  })
  const form = { ...defaultBackupCreateForm, includeDeviceData: true }
  const fleet = devices([
    ['Pixel', 'running'],
    ['Tablet', 'running'],
    ['Watch', 'stopped']
  ])

  it('names the running devices a backup leaves out', () => {
    expect(runningDevicesNote(form, fleet)).toBe(
      'Pixel and Tablet are running, so their data is left out. Stop them first to include it.'
    )
  })

  it('says running devices stop, are copied and start again', () => {
    expect(runningDevicesNote({ ...form, runningDevices: 'stop' }, fleet)).toBe(
      'Pixel and Tablet stop once their running work finishes, and start again when their data is copied.'
    )
  })

  it('counts only the chosen devices', () => {
    expect(runningDevicesNote({ ...form, deviceSelection: 'chosen', deviceIds: ['tablet', 'watch'] }, fleet)).toBe(
      'Tablet is running, so its data is left out. Stop it first to include it.'
    )
    expect(runningDevicesNote({ ...form, deviceSelection: 'chosen', deviceIds: ['watch'] }, fleet)).toBe(
      'No device in this backup is running.'
    )
  })

  it('shortens long lists', () => {
    const many = devices(['A', 'B', 'C', 'D', 'E'].map(name => [name, 'running']))
    expect(runningDevicesNote({ ...form, runningDevices: 'stop' }, many)).toBe(
      'A, B, C and 2 more stop once their running work finishes, and start again when their data is copied.'
    )
  })

  it('waits for the estimate', () => {
    expect(runningDevicesNote(form, null)).toBeNull()
  })
})
