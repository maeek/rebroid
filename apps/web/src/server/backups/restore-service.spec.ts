import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getCurrentUser, requireAdmin } from '@/server/auth/authorization'
import { userService } from '@/server/auth/user'
import { PublicActionError } from '@/server/errors/public-action-error'
import { orchestratorBackupsClient } from '@/server/orchestrator/backups/client'
import { appendAuditEvent } from '@/server/persistence/audit-repository'
import {
  dismissRestoreResult,
  loadConsoleRestoreStatus,
  loadSetupRestoreStatus,
  requestRestore,
  setupRestoreOffered,
  startRestorePreflight
} from './restore-service'
import { findSetupAdministrator } from './setup-administrator'

vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn(), getCurrentUser: vi.fn() }))
vi.mock('@/server/auth/user', () => ({ userService: { verifyUserPassword: vi.fn() } }))
vi.mock('@/server/persistence/audit-repository', () => ({ appendAuditEvent: vi.fn() }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('./setup-administrator', () => ({ findSetupAdministrator: vi.fn() }))
vi.mock('@/server/orchestrator/backups/client', () => ({
  orchestratorBackupsClient: {
    startRestorePreflight: vi.fn(),
    getRestorePreflight: vi.fn(),
    requestRestore: vi.fn(),
    restoreStatus: vi.fn(),
    restoreResult: vi.fn(),
    dismissRestoreResult: vi.fn(),
    setupEligibility: vi.fn()
  }
}))

const admin = { id: 'admin-1', name: 'Ada', username: 'ada', isPlatformAdmin: true } as Awaited<
  ReturnType<typeof requireAdmin>
>
const fileName = 'rebroid-backup-20261213T100000Z.zip'
const preflightId = '00000000-0000-4000-8000-000000000001'
const input = { preflightId, keepCurrentDeviceData: true, password: 'admin password', confirmation: 'RESTORE' }

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(requireAdmin).mockResolvedValue(admin)
  vi.mocked(getCurrentUser).mockResolvedValue(admin)
  vi.mocked(findSetupAdministrator).mockResolvedValue(admin)
  vi.mocked(userService.verifyUserPassword).mockResolvedValue(true)
  vi.mocked(orchestratorBackupsClient.setupEligibility).mockResolvedValue({ empty: true, reasons: [] })
  vi.mocked(orchestratorBackupsClient.requestRestore).mockResolvedValue({ state: 'quiescing' })
  vi.mocked(orchestratorBackupsClient.getRestorePreflight).mockResolvedValue({
    id: preflightId,
    status: 'passed',
    fileName
  })
  vi.mocked(orchestratorBackupsClient.startRestorePreflight).mockResolvedValue({
    id: preflightId,
    status: 'running',
    fileName
  })
})

describe('requestRestore', () => {
  it('re-verifies the password, audits the request, then schedules the restore for the administrator', async () => {
    const order: string[] = []
    vi.mocked(appendAuditEvent).mockImplementation(() => void order.push('audit'))
    vi.mocked(orchestratorBackupsClient.requestRestore).mockImplementation(async () => {
      order.push('restore')
      return { state: 'quiescing' }
    })

    await expect(requestRestore('console', input)).resolves.toEqual({ state: 'quiescing' })

    expect(userService.verifyUserPassword).toHaveBeenCalledWith('admin-1', 'admin password')
    expect(order).toEqual(['audit', 'restore'])
    expect(appendAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: 'admin-1',
        category: 'backup',
        action: 'backup.restore.requested',
        resourceType: 'backup_file',
        resourceId: fileName,
        resourceLabel: fileName,
        details: { entryPoint: 'console', keepCurrentDeviceData: true, preflightId }
      })
    )
    expect(JSON.stringify(vi.mocked(appendAuditEvent).mock.calls)).not.toContain('admin password')
    expect(orchestratorBackupsClient.requestRestore).toHaveBeenCalledWith({
      preflightId,
      keepCurrentDeviceData: true,
      entryPoint: 'console',
      requestedBy: { userId: 'admin-1', label: 'Ada' }
    })
  })

  it('records that the request failed when the orchestrator refuses the restore', async () => {
    const refusal = new Error('Not enough space.')
    vi.mocked(orchestratorBackupsClient.requestRestore).mockRejectedValue(refusal)

    await expect(requestRestore('console', input)).rejects.toBe(refusal)

    expect(vi.mocked(appendAuditEvent).mock.calls.map(([event]) => [event.action, event.outcome])).toEqual([
      ['backup.restore.requested', 'success'],
      ['backup.restore.requested', 'failure']
    ])
    expect(appendAuditEvent).toHaveBeenLastCalledWith(
      expect.objectContaining({
        actorUserId: 'admin-1',
        resourceId: fileName,
        details: { entryPoint: 'console', keepCurrentDeviceData: true, preflightId }
      })
    )
  })

  it('refuses a wrong password or confirmation before anything is written', async () => {
    vi.mocked(userService.verifyUserPassword).mockResolvedValue(false)
    await expect(requestRestore('console', input)).rejects.toMatchObject({
      message: 'Password is incorrect.',
      status: 422
    })
    vi.mocked(userService.verifyUserPassword).mockResolvedValue(true)
    await expect(requestRestore('console', { ...input, confirmation: 'restore' })).rejects.toMatchObject({
      status: 422
    })

    expect(appendAuditEvent).not.toHaveBeenCalled()
    expect(orchestratorBackupsClient.requestRestore).not.toHaveBeenCalled()
  })

  it('lets only the initial administrator of an empty instance restore from setup', async () => {
    await requestRestore('setup', input)
    expect(requireAdmin).not.toHaveBeenCalled()
    expect(orchestratorBackupsClient.requestRestore).toHaveBeenCalledWith(
      expect.objectContaining({ entryPoint: 'setup' })
    )

    vi.mocked(orchestratorBackupsClient.requestRestore).mockClear()
    vi.mocked(orchestratorBackupsClient.setupEligibility).mockResolvedValue({ empty: false, reasons: ['devices'] })
    await expect(requestRestore('setup', input)).rejects.toMatchObject({ code: 'conflict', status: 409 })

    vi.mocked(findSetupAdministrator).mockResolvedValue(null)
    await expect(requestRestore('setup', input)).rejects.toMatchObject({ code: 'forbidden', status: 403 })
    expect(orchestratorBackupsClient.requestRestore).not.toHaveBeenCalled()
  })

  it('refuses non-administrators on the console', async () => {
    vi.mocked(requireAdmin).mockRejectedValue(
      new PublicActionError('Administrator access is required.', { code: 'forbidden', status: 403 })
    )
    await expect(startRestorePreflight('console', { fileName, passphrase: 'secret' })).rejects.toMatchObject({
      code: 'forbidden'
    })
    await expect(requestRestore('console', input)).rejects.toMatchObject({ code: 'forbidden' })
    expect(orchestratorBackupsClient.startRestorePreflight).not.toHaveBeenCalled()
  })
})

describe('startRestorePreflight', () => {
  it('names the administrator who checks the backup, from the console and the setup screen', async () => {
    for (const entryPoint of ['console', 'setup'] as const) {
      vi.mocked(orchestratorBackupsClient.startRestorePreflight).mockClear()

      await startRestorePreflight(entryPoint, { fileName, passphrase: 'secret' })

      expect(orchestratorBackupsClient.startRestorePreflight).toHaveBeenCalledWith({
        fileName,
        passphrase: 'secret',
        requestedBy: { userId: 'admin-1', label: 'Ada' }
      })
    }
  })

  it('sends no passphrase for a backup without one', async () => {
    await startRestorePreflight('console', { fileName, passphrase: '' })

    expect(orchestratorBackupsClient.startRestorePreflight).toHaveBeenCalledWith({
      fileName,
      requestedBy: { userId: 'admin-1', label: 'Ada' }
    })
  })
})

describe('restore status', () => {
  const blockedBy = {
    machine: { kind: 'android' as const, id: 'pixel', name: 'Pixel' },
    message: 'Did not stop.',
    notRestarted: []
  }

  it('tells every signed-in user that a restore is running and only administrators what blocked it', async () => {
    vi.mocked(orchestratorBackupsClient.restoreStatus).mockResolvedValue({ state: 'idle', blockedBy })
    await expect(loadConsoleRestoreStatus()).resolves.toEqual({ state: 'idle', blockedBy })

    vi.mocked(getCurrentUser).mockResolvedValue({ ...admin, isPlatformAdmin: false })
    await expect(loadConsoleRestoreStatus()).resolves.toEqual({ state: 'idle' })
    expect(getCurrentUser).toHaveBeenCalledWith('api')
  })

  it('answers the setup screen only for its administrator', async () => {
    vi.mocked(orchestratorBackupsClient.restoreStatus).mockResolvedValue({ state: 'quiescing' })
    await expect(loadSetupRestoreStatus()).resolves.toEqual({ state: 'quiescing' })

    vi.mocked(findSetupAdministrator).mockResolvedValue(null)
    await expect(loadSetupRestoreStatus()).rejects.toMatchObject({ status: 401 })
  })
})

describe('setupRestoreOffered', () => {
  it('offers the setup restore only to the sole administrator of an empty instance', async () => {
    await expect(setupRestoreOffered()).resolves.toBe(true)

    vi.mocked(orchestratorBackupsClient.setupEligibility).mockResolvedValue({ empty: false, reasons: ['workflows'] })
    await expect(setupRestoreOffered()).resolves.toBe(false)

    vi.mocked(orchestratorBackupsClient.setupEligibility).mockRejectedValue(new Error('down'))
    await expect(setupRestoreOffered()).resolves.toBe(false)

    vi.mocked(findSetupAdministrator).mockResolvedValue(null)
    await expect(setupRestoreOffered()).resolves.toBe(false)
  })

  it('gives the orchestrator a short deadline so the setup screen does not wait on it', async () => {
    await setupRestoreOffered()

    expect(orchestratorBackupsClient.setupEligibility).toHaveBeenCalledWith({ timeoutMs: 2_000 })
  })
})

describe('dismissRestoreResult', () => {
  it('requires an administrator', async () => {
    vi.mocked(orchestratorBackupsClient.dismissRestoreResult).mockResolvedValue(null)
    await expect(dismissRestoreResult()).resolves.toBeNull()
    expect(requireAdmin).toHaveBeenCalledWith('api')
  })
})
