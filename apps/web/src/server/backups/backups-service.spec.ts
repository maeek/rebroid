import { beforeEach, describe, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { requireAdmin } from '@/server/auth/authorization'
import { PublicActionError } from '@/server/errors/public-action-error'
import { orchestratorBackupsClient } from '@/server/orchestrator/backups/client'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import {
  cancelBackup,
  createBackup,
  createBackupInput,
  deleteBackupFile,
  loadBackupsOverview,
  readBackupDefinitions
} from './backups-service'
import { sendWebSnapshot } from './web-snapshot'
import type { BackupJob, BackupChoices } from '@/shared/contracts/backups'

vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('./web-snapshot', () => ({ sendWebSnapshot: vi.fn() }))
vi.mock('@/server/orchestrator/backups/client', () => ({
  orchestratorBackupsClient: {
    createJob: vi.fn(),
    getJob: vi.fn(),
    cancelJob: vi.fn(),
    listJobs: vi.fn(),
    listFiles: vi.fn(),
    deleteFile: vi.fn(),
    readDefinitions: vi.fn(),
    restoreResult: vi.fn()
  }
}))

const admin = { id: 'admin-1', name: 'Ada', username: 'ada', isPlatformAdmin: true } as Awaited<
  ReturnType<typeof requireAdmin>
>

const options: BackupChoices = { includeUploads: true }

const job: BackupJob = {
  id: '00000000-0000-4000-8000-000000000001',
  status: 'queued',
  phase: 'awaiting_web_snapshot',
  bytesWritten: 0,
  estimatedBytes: 100,
  fileName: null,
  error: null,
  devicesNotRestarted: [],
  createdAt: '2026-12-13T10:00:00.000Z',
  startedAt: null,
  completedAt: null,
  ownerLabel: 'Ada'
}

const passphrase = 'a long enough passphrase'

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(requireAdmin).mockResolvedValue(admin)
  vi.mocked(orchestratorBackupsClient.createJob).mockResolvedValue(job)
  vi.mocked(orchestratorBackupsClient.getJob).mockResolvedValue({ ...job, status: 'running', phase: 'databases' })
  vi.mocked(orchestratorBackupsClient.cancelJob).mockResolvedValue({ ...job, status: 'cancelled' })
})

describe('backups service', () => {
  it('creates the job for the signed-in administrator, hands over the web snapshot and audits the backup', async () => {
    const created = await createBackup({ options, passphrase })

    expect(requireAdmin).toHaveBeenCalledWith('api')
    expect(orchestratorBackupsClient.createJob).toHaveBeenCalledWith({
      options,
      passphrase,
      requestedBy: { userId: 'admin-1', label: 'Ada' }
    })
    expect(sendWebSnapshot).toHaveBeenCalledWith(job.id)
    expect(created).toMatchObject({ id: job.id, status: 'running' })
    expect(recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: 'admin-1',
        category: 'backup',
        action: 'backup.created',
        resourceType: 'backup_job',
        resourceId: job.id,
        details: { options }
      })
    )
    expect(JSON.stringify(vi.mocked(recordAuditEvent).mock.calls)).not.toContain(passphrase)
  })

  it('creates a backup without a passphrase', async () => {
    await createBackup({ options, passphrase: '' })

    expect(orchestratorBackupsClient.createJob).toHaveBeenCalledWith({
      options,
      requestedBy: { userId: 'admin-1', label: 'Ada' }
    })
  })

  it('accepts an empty passphrase or one of at least 12 characters', () => {
    expect(createBackupInput.safeParse({ options, passphrase: '' }).success).toBe(true)
    expect(createBackupInput.safeParse({ options, passphrase: 'twelve chars' }).success).toBe(true)
    expect(createBackupInput.safeParse({ options, passphrase: 'eleven char' }).success).toBe(false)
  })

  it('takes a backup only with the uploads chosen, and none of the choices of older releases', () => {
    expect(createBackupInput.safeParse({ options: {}, passphrase: '' }).success).toBe(false)
    expect(
      createBackupInput.safeParse({ options: { ...options, includeDeviceData: true }, passphrase: '' }).success
    ).toBe(false)
  })

  it('cancels the job when the web snapshot cannot be handed over', async () => {
    vi.mocked(sendWebSnapshot).mockRejectedValue(new OrchestratorRequestError('Gone', 503))

    await expect(createBackup({ options, passphrase })).rejects.toThrow('Gone')
    expect(orchestratorBackupsClient.cancelJob).toHaveBeenCalledWith(job.id)
    expect(recordAuditEvent).not.toHaveBeenCalled()
  })

  it('refuses non-administrators before reaching the orchestrator', async () => {
    vi.mocked(requireAdmin).mockRejectedValue(
      new PublicActionError('Administrator access is required.', { code: 'forbidden', status: 403 })
    )

    await expect(loadBackupsOverview()).rejects.toMatchObject({ code: 'forbidden' })
    await expect(createBackup({ options, passphrase })).rejects.toMatchObject({ code: 'forbidden' })
    await expect(deleteBackupFile('rebroid-backup-20261213T100000Z.zip')).rejects.toMatchObject({ code: 'forbidden' })
    expect(orchestratorBackupsClient.listFiles).not.toHaveBeenCalled()
    expect(orchestratorBackupsClient.createJob).not.toHaveBeenCalled()
    expect(orchestratorBackupsClient.deleteFile).not.toHaveBeenCalled()
  })

  it('audits cancelling a job and deleting a backup file', async () => {
    await expect(cancelBackup(job.id)).resolves.toMatchObject({ status: 'cancelled' })
    await deleteBackupFile('rebroid-backup-20261213T100000Z.zip')

    expect(orchestratorBackupsClient.deleteFile).toHaveBeenCalledWith('rebroid-backup-20261213T100000Z.zip')
    expect(vi.mocked(recordAuditEvent).mock.calls.map(([event]) => [event.action, event.resourceId])).toEqual([
      ['backup.cancelled', job.id],
      ['backup.deleted', 'rebroid-backup-20261213T100000Z.zip']
    ])
  })

  it('reads the definitions in a backup and audits it without the passphrase', async () => {
    const answer = new Response('zip')
    vi.mocked(orchestratorBackupsClient.readDefinitions).mockResolvedValue(answer)
    const fileName = 'rebroid-backup-20261213T100000Z.zip'

    await expect(readBackupDefinitions(fileName, passphrase)).resolves.toBe(answer)

    expect(orchestratorBackupsClient.readDefinitions).toHaveBeenCalledWith(fileName, { passphrase }, undefined)
    expect(recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'backup.definitions_downloaded', resourceId: fileName })
    )
    expect(JSON.stringify(vi.mocked(recordAuditEvent).mock.calls)).not.toContain(passphrase)
  })

  it('leaves no audit of definitions that could not be read', async () => {
    vi.mocked(orchestratorBackupsClient.readDefinitions).mockRejectedValue(new OrchestratorRequestError('Wrong', 422))

    await expect(readBackupDefinitions('rebroid-backup-20261213T100000Z.zip')).rejects.toThrow('Wrong')
    expect(recordAuditEvent).not.toHaveBeenCalled()
  })

  it('lists backup files, jobs and the last restore result together', async () => {
    vi.mocked(orchestratorBackupsClient.listFiles).mockResolvedValue([])
    vi.mocked(orchestratorBackupsClient.listJobs).mockResolvedValue([job])
    vi.mocked(orchestratorBackupsClient.restoreResult).mockResolvedValue(null)

    await expect(loadBackupsOverview()).resolves.toEqual({ files: [], jobs: [job], restoreResult: null })
  })

  it('still lists backups when the last restore result cannot be read', async () => {
    vi.mocked(orchestratorBackupsClient.listFiles).mockResolvedValue([])
    vi.mocked(orchestratorBackupsClient.listJobs).mockResolvedValue([])
    vi.mocked(orchestratorBackupsClient.restoreResult).mockRejectedValue(new OrchestratorRequestError('Bad', 502))

    await expect(loadBackupsOverview()).resolves.toEqual({ files: [], jobs: [], restoreResult: null })
  })
})
