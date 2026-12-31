import { createFormatter, createTranslator } from 'next-intl'
import { describe, expect, it } from 'vitest'
import { loadMessages } from '@/i18n/load-messages'
import { formatBytes, type FormatBytesPrecision } from '@/lib/format-bytes'
import {
  restoreCheckProgress,
  restorePreflightFailure,
  restoreResultWarnings,
  restoreSpaceNeeded,
  restoreSpaceShortfall
} from './restore-presentation'
import type { RestorePreflightReport, RestoreResult } from '@/shared/contracts/backups'

const t = createTranslator({ locale: 'en', messages: loadMessages('en'), namespace: 'settingsBackups' })

const space: RestorePreflightReport['space'] = {
  stagingBytes: 1_000_000,
  backupsFreeBytes: 50_000_000_000,
  restoredVolumeBytes: 2_000_000_000,
  currentDeviceDataBytes: 3_000_000_000,
  volumesFreeBytes: 4_000_000_000,
  uploadBytes: 0,
  uploadsFreeBytes: 50_000_000_000,
  preRestoreCopyBytes: 0,
  fitsKeepingCurrentDeviceData: false,
  fitsDiscardingCurrentDeviceData: true
}

const result: RestoreResult = {
  id: 'r1',
  status: 'succeeded',
  entryPoint: 'console',
  requestedBy: { userId: 'admin', label: 'Admin' },
  startedAt: '2026-12-13T10:00:00.000Z',
  completedAt: '2026-12-13T10:05:00.000Z',
  backup: {
    fileName: 'rebroid-backup-20261212T100000Z.zip',
    createdAt: '2026-12-12T10:00:00.000Z',
    rebroidVersion: 'v0.8.0'
  },
  preRestoreFolder: 'pre-restore-20261213T100000Z',
  preRestoreVolumes: [],
  deviceDataRollbackAvailable: true,
  warnings: { apiTokens: 0, imagesToRebuild: [], skippedDevices: [], reattachDevices: [], untrackedVolumes: [] }
}

describe('restoreCheckProgress', () => {
  it('shows how much of the backup has been checked', () => {
    expect(
      restoreCheckProgress(t, formatBytes, {
        phase: 'verifying',
        bytesVerified: 512 * 1024 ** 2,
        totalBytes: 2 * 1024 ** 3
      })
    ).toEqual({ label: 'Checking every file in the backup', percent: 25, detail: '512 MB of 2 GB checked' })
  })

  it('names the quick steps without a percentage', () => {
    expect(
      restoreCheckProgress(t, formatBytes, { phase: 'opening_secrets', bytesVerified: 0, totalBytes: null })
    ).toEqual({
      label: 'Opening the backup with the passphrase',
      percent: null,
      detail: null
    })
    expect(restoreCheckProgress(t, formatBytes, undefined).label).toBe('Starting the check')
  })
})

describe('restorePreflightFailure', () => {
  it('asks for the passphrase again when it is wrong', () => {
    expect(restorePreflightFailure(t, { code: 'wrong_passphrase', message: 'auth tag mismatch' })).toEqual({
      title: 'Wrong passphrase',
      description: 'The passphrase does not open this backup. Check it and try again.',
      retryPassphrase: true
    })
  })

  it('asks for the passphrase of a protected backup', () => {
    expect(restorePreflightFailure(t, { code: 'passphrase_required', message: 'Needs it.' })).toEqual({
      title: 'Passphrase needed',
      description: 'This backup is protected by a passphrase. Enter it and check again.',
      retryPassphrase: true
    })
  })

  it('names the Rebroid version a newer backup needs', () => {
    expect(
      restorePreflightFailure(t, {
        code: 'backup_newer',
        message: 'raw detail',
        details: { requiredVersion: 'v0.9.1' }
      }).description
    ).toBe('This backup was made by a newer Rebroid. Update this instance to v0.9.1 or later, then restore it.')
  })

  it('keeps raw failures out of the console', () => {
    const failure = restorePreflightFailure(t, { code: 'preparer_failed', message: 'SQLITE_CORRUPT at /app/data/x' })
    expect(failure.description).not.toContain('SQLITE')
    expect(restorePreflightFailure(t, { code: 'internal', message: 'stack trace' }).description).not.toContain('stack')
    expect(restorePreflightFailure(t, undefined).title).toBe('Could not check the backup')
  })

  it('explains a keyring file that lacks the keys of the backup', () => {
    const failure = restorePreflightFailure(t, { code: 'keyring_mismatch', message: 'The keyring file /srv/keys' })
    expect(failure.title).toBe('The keyring does not match')
    expect(failure.description).toContain('WORKFLOW_INPUT_ENCRYPTION_KEYS_FILE')
    expect(failure.description).not.toContain('/srv/keys')
  })

  it('shows the authored explanation for keys set in the environment', () => {
    const message = 'This host sets MFA_ENCRYPTION_KEY in its environment. Remove it and restart before restoring.'
    expect(restorePreflightFailure(t, { code: 'environment_keys', message }).description).toBe(message)
  })
})

const format = createFormatter({ locale: 'en', timeZone: 'UTC' })

describe('restoreSpaceNeeded', () => {
  it('adds the copy of current device data only when it is kept', () => {
    expect(restoreSpaceNeeded(space, true)).toBe(5_000_000_000)
    expect(restoreSpaceNeeded(space, false)).toBe(2_000_000_000)
    expect(restoreSpaceNeeded({ ...space, currentDeviceDataBytes: null }, true)).toBe(2_000_000_000)
  })
})

describe('restoreSpaceShortfall', () => {
  it('names device data when it does not fit on the volume filesystem', () => {
    expect(restoreSpaceShortfall(space, true)).toBe('device_data')
    expect(restoreSpaceShortfall(space, false)).toBeNull()
  })

  it('names the files when device data fits but the copied state or the APKs do not', () => {
    expect(restoreSpaceShortfall({ ...space, fitsDiscardingCurrentDeviceData: false }, false)).toBe('files')
  })
})

describe('restoreResultWarnings', () => {
  it('lists everything that still needs attention', () => {
    expect(
      restoreResultWarnings(t, format, {
        ...result,
        deviceDataRollbackAvailable: false,
        warnings: {
          apiTokens: 2,
          imagesToRebuild: [{ deviceId: 'a', name: 'Pixel', image: 'redroid:14' }],
          skippedDevices: [{ applicationId: 'b', name: 'Tablet', reason: 'running', message: 'It was running.' }],
          reattachDevices: [{ deviceId: 'c', name: 'Phone' }],
          untrackedVolumes: ['rebroid-old-data']
        }
      })
    ).toEqual([
      '2 API tokens from the backup are valid again, including any revoked since it was made. Revoke the ones you no longer use.',
      'Pixel needs its runtime image rebuilt (redroid:14).',
      'Tablet was not in the backup: It was running.',
      'Phone must be attached again.',
      'Rebroid no longer tracks volume rebroid-old-data. It was left in place.',
      'Device data was replaced without a copy, so it cannot be rolled back.'
    ])
  })

  it('says which devices stay on an egress gateway and need its container to run here', () => {
    expect(
      restoreResultWarnings(t, format, {
        ...result,
        warnings: {
          ...result.warnings,
          egressRoutes: [{ deviceId: 'd', name: 'Signal', gatewayName: 'Netherlands', containerName: 'gluetun-nl' }]
        }
      })
    ).toEqual([
      'Signal stays on egress gateway Netherlands and has no internet until container gluetun-nl runs on this host.'
    ])
  })

  it('says that the GPU of the Android settings is not in this server', () => {
    const [line, ...rest] = restoreResultWarnings(t, format, {
      ...result,
      warnings: { ...result.warnings, missingRenderDevice: '/dev/dri/renderD129' }
    })
    expect(line).toContain('/dev/dri/renderD129')
    expect(rest).toEqual([])
  })

  it('names each host with an agent', () => {
    expect(
      restoreResultWarnings(t, format, {
        ...result,
        warnings: { ...result.warnings, agentHosts: [{ id: 'lab-1', name: 'Lab server' }] }
      })
    ).toEqual([
      'Host Lab server returns with the agent it had at the time of the backup. An agent enrolled later needs a new command.'
    ])
  })

  it('names the machines that come back without their files, and counts the rest of a long list', () => {
    const lines = (...names: string[]) =>
      restoreResultWarnings(t, format, {
        ...result,
        warnings: {
          ...result.warnings,
          startsEmpty: names.map(name => ({ kind: 'android' as const, id: name, name }))
        }
      })
    expect(lines('Pixel')).toEqual(['Pixel starts without its files: neither the backup nor this server has them.'])
    expect(lines('A', 'B', 'C', 'D', 'E')).toEqual([
      'A, B, C and 2 more start without their files: neither the backup nor this server has them.'
    ])
    expect(lines()).toEqual([])
  })

  it('has nothing to say about a clean restore', () => {
    expect(restoreResultWarnings(t, format, result)).toEqual([])
  })
})

describe('restore check wording in Polish', () => {
  const pl = createTranslator({ locale: 'pl', messages: loadMessages('pl'), namespace: 'settingsBackups' })
  const bytes = (value: number, options: { precision?: FormatBytesPrecision } = {}) =>
    formatBytes(value, { ...options, locale: 'pl' })

  it('formats the checked size the Polish way', () => {
    expect(
      restoreCheckProgress(pl, bytes, { phase: 'verifying', bytesVerified: 1.5 * 1024 ** 3, totalBytes: 6 * 1024 ** 3 })
        .detail
    ).toBe('Sprawdzono 1,5 GB z 6 GB')
  })

  it('counts API tokens with Polish plural forms', () => {
    expect(restoreResultWarnings(pl, format, { ...result, warnings: { ...result.warnings, apiTokens: 5 } })[0]).toMatch(
      /^5 tokenów API z kopii zapasowej znów działa/
    )
  })
})
