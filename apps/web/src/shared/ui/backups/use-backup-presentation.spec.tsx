import { renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { withIntl } from '@/test/intl-provider'
import { useBackupPresentation } from './use-backup-presentation'
import type { BackupJob, BackupOptions } from '@/shared/contracts/backups'

const GiB = 1024 ** 3
const startedAt = '2026-12-13T10:00:00.000Z'
const options: BackupOptions = {
  includeDeviceData: true,
  skipUserFiles: false,
  profiles: 'active',
  deviceIds: null,
  runningDevices: 'skip',
  includeApks: true,
  includeExternalAdbKey: false
}
const job = { status: 'running', phase: 'volumes', bytesWritten: GiB, estimatedBytes: 4 * GiB, startedAt } as BackupJob
const at = (seconds: number) => Date.parse(startedAt) + seconds * 1000

describe('useBackupPresentation', () => {
  it('describes backup contents and progress in English', () => {
    const { result } = renderHook(() => useBackupPresentation())
    expect(result.current.contentsSummary(options)).toBe('Device data · active profiles · uploaded files')
    expect(result.current.jobProgressText(job, at(100))).toBe(
      'Copying device data · 1 GB of up to 4 GB written · about 5 min left'
    )
  })

  it('describes backup contents and progress in Polish', () => {
    const { result } = renderHook(() => useBackupPresentation(), { wrapper: withIntl('pl') })
    expect(result.current.contentsSummary(options)).toBe('Dane urządzeń · aktywne profile · przesłane pliki')
    expect(result.current.jobProgressText(job, at(100))).toBe(
      'Kopiowanie danych urządzeń · zapisano 1 GB z maksymalnie 4 GB · zostało około 5 min'
    )
  })
})
