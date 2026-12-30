import { AuthPage } from '@/features/auth/components/auth-page'
import { RequiredPasswordChangePageClient } from '@/features/auth/pages/required-password-change/page-client'
import { BackupsPage } from '@/features/settings/backups/backups-page'
import { SetupRestore } from '@/features/settings/backups/setup-restore'
import type { BackupFile, BackupJob, BackupOptions, BackupsOverview, RestoreResult } from '@/shared/contracts/backups'

const GiB = 1024 ** 3

const configuration: BackupOptions = {
  includeDeviceData: false,
  skipUserFiles: true,
  profiles: 'all',
  deviceIds: null,
  runningDevices: 'skip',
  includeApks: true,
  includeExternalAdbKey: false
}
const withDeviceData: BackupOptions = { ...configuration, includeDeviceData: true, runningDevices: 'stop' }

const file = (
  fileName: string,
  createdAt: string,
  sizeBytes: number,
  options: BackupOptions,
  passphraseProtected = true
): BackupFile => ({
  fileName,
  sizeBytes,
  modifiedAt: createdAt,
  manifest: {
    rebroidVersion: 'v0.8.0',
    createdAt,
    options,
    deviceCount: options.includeDeviceData ? 3 : 0,
    volumeCount: options.includeDeviceData ? 4 : 0,
    apkCount: 2,
    skippedDevices: [],
    passphraseProtected
  }
})

const files: BackupFile[] = [
  file('rebroid-backup-20261213T091500Z.zip', '2026-12-13T09:15:00.000Z', 6.4 * GiB, withDeviceData),
  file('rebroid-backup-20261212T180000Z.zip', '2026-12-12T18:00:00.000Z', 48 * 1024 ** 2, configuration, false),
  {
    fileName: 'rebroid-backup-20261101T080000Z.zip',
    sizeBytes: 1024,
    modifiedAt: '2026-11-01T08:00:00.000Z',
    manifest: null
  }
]

/** Relative to the page load, so a finished job counts as recent and a running one has a steady rate. */
const job = (overrides: Partial<BackupJob>): BackupJob => {
  const now = Date.now()
  return {
    id: '00000000-0000-4000-8000-0000000000b1',
    status: 'running',
    phase: 'volumes',
    bytesWritten: 2.1 * GiB,
    estimatedBytes: 7.5 * GiB,
    fileName: 'rebroid-backup-20261213T101500Z.zip',
    error: null,
    options: withDeviceData,
    skippedDevices: [],
    stoppedDeviceIds: ['pixel', 'tablet'],
    devicesNotRestarted: [],
    createdAt: new Date(now - 4 * 60_000).toISOString(),
    startedAt: new Date(now - 4 * 60_000).toISOString(),
    completedAt: null,
    ownerLabel: 'Admin',
    ...overrides
  }
}

const restoreResult: RestoreResult = {
  id: '00000000-0000-4000-8000-0000000000c1',
  status: 'succeeded',
  entryPoint: 'console',
  requestedBy: { userId: 'admin', label: 'Admin' },
  startedAt: '2026-12-13T08:00:00.000Z',
  completedAt: '2026-12-13T08:04:00.000Z',
  backup: {
    fileName: 'rebroid-backup-20261212T180000Z.zip',
    createdAt: '2026-12-12T18:00:00.000Z',
    rebroidVersion: 'v0.8.0'
  },
  preRestoreFolder: 'pre-restore-20261213T080000Z',
  preRestoreVolumes: [],
  deviceDataRollbackAvailable: true,
  warnings: {
    apiTokens: 3,
    imagesToRebuild: [{ deviceId: 'pixel', name: 'Pixel 8', image: 'rebroid/redroid:14.0.0-gapps' }],
    skippedDevices: [],
    reattachDevices: [{ deviceId: 'desk', name: 'Desk phone' }],
    untrackedVolumes: []
  }
}

const overviews: Record<string, () => BackupsOverview> = {
  list: () => ({ files, jobs: [], restoreResult: null }),
  empty: () => ({ files: [], jobs: [], restoreResult: null }),
  running: () => ({ files, jobs: [job({})], restoreResult: null }),
  completed: () => ({
    files,
    jobs: [job({ status: 'completed', phase: 'done', bytesWritten: 6.4 * GiB, completedAt: new Date().toISOString() })],
    restoreResult: null
  }),
  failed: () => ({
    files,
    jobs: [
      job({
        status: 'failed',
        phase: 'done',
        error: 'The backups directory ran out of space.',
        completedAt: new Date().toISOString()
      })
    ],
    restoreResult: null
  }),
  restored: () => ({ files, jobs: [], restoreResult })
}

/** The Backups page and the setup-screen restore with fixture data; the e2e spec mocks their BFF calls. */
export const BackupsPreview = ({ state }: { state: string }) => {
  if (state === 'setup')
    return (
      <AuthPage>
        <RequiredPasswordChangePageClient
          displayName='Administrator'
          username='admin'
          canSkip={false}
          passwordMinimumLength={12}
          restore={<SetupRestore />}
        />
      </AuthPage>
    )
  const overview = (overviews[state === 'remote' ? 'list' : state] ?? overviews.list)()
  return (
    <BackupsPage
      {...overview}
      hostKinds={{ value: state === 'remote' ? ['local', 'agent', 'ssh'] : [] }}
    />
  )
}
