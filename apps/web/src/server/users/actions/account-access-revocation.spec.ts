import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { userService } from '@/server/auth/user'
import { mutateUsersFile, readUsersFile } from '@/server/auth/user-store'
import { runDueWebMaintenance } from '@/server/maintenance/web-maintenance'
import { revokeAllAccountSessions } from '@/server/persistence/account-sessions-repository'
import { getDatabase, resetDatabaseForTests } from '@/server/persistence/database'
import { writeUsersFileToDatabase } from '@/server/persistence/users-repository'
import { hasPendingViewerRevocation, listDueWebMaintenance } from '@/server/persistence/web-maintenance-repository'
import { clearContainerWorkspaceOwners } from '@/server/users/clear-container-workspace-owners'
import { clearVirtualMachineOwners } from '@/server/users/clear-virtual-machine-owners'
import { deleteRemoteDesktopsOfUsers } from '@/server/users/delete-remote-desktops'
import { revokeViewerSessionsForUsers } from '@/server/users/revoke-viewer-sessions'
import { createViewerRevocationJob, finishViewerRevocation } from '@/server/users/viewer-revocation-job'
import { createTestSessionIdentity } from '@/test/test-administrator'
import { requireAdminUser } from '../shared'
import { deleteUserGroupsAction, deleteUsersAction, setUsersDisabledAction } from './bulk-account-actions'
import { createUserAction } from './create-user-action'
import { updateUserAction } from './update-user-action'
import { updateUserGroupAction } from './update-user-group-action'

vi.mock('../shared', () => ({ requireAdminUser: vi.fn(), revalidateUsersPage: vi.fn() }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/users/revoke-viewer-sessions', () => ({ revokeViewerSessionsForUsers: vi.fn() }))
vi.mock('@/server/users/clear-virtual-machine-owners', () => ({ clearVirtualMachineOwners: vi.fn() }))
vi.mock('@/server/users/clear-container-workspace-owners', () => ({ clearContainerWorkspaceOwners: vi.fn() }))
vi.mock('@/server/users/delete-remote-desktops', () => ({ deleteRemoteDesktopsOfUsers: vi.fn() }))
vi.mock('@/server/persistence/users-repository', async importOriginal => {
  const actual = await importOriginal<typeof import('@/server/persistence/users-repository')>()
  return { ...actual, writeUsersFileToDatabase: vi.fn(actual.writeUsersFileToDatabase) }
})

const revoke = vi.mocked(revokeViewerSessionsForUsers)
const clearVmOwners = vi.mocked(clearVirtualMachineOwners)
const clearWorkspaceOwners = vi.mocked(clearContainerWorkspaceOwners)
const deleteDesktops = vi.mocked(deleteRemoteDesktopsOfUsers)
const writes = vi.mocked(writeUsersFileToDatabase)
const currentAdmin = async (id = 'admin') => {
  const user = await userService.getUserById(id)
  if (!user?.isPlatformAdmin || user.disabled || user.passwordChangeRequired) throw new Error('Access denied')
  return { ...user, identity: createTestSessionIdentity(user) }
}

const administrator = async () => ({ identity: (await currentAdmin()).identity, requestId: 'test-request' })
const pendingJobs = () => listDueWebMaintenance(Date.now() + 60_000, 100)

describe('account access revocation', () => {
  let directory: string
  let userId: string

  beforeEach(async () => {
    vi.resetAllMocks()
    directory = await mkdtemp(join(tmpdir(), 'rebroid-web-revocation-'))
    vi.stubEnv('WEB_DATABASE_PATH', join(directory, 'state.sqlite'))
    vi.stubEnv('INITIAL_ADMIN_PASSWORD', 'initial-admin-password')
    await userService.completeRequiredPasswordChange('admin', 'initial-admin-password', 'replacement-password')
    vi.mocked(requireAdminUser).mockImplementation(() => currentAdmin())
    revoke.mockResolvedValue(undefined)
    clearVmOwners.mockResolvedValue(undefined)
    clearWorkspaceOwners.mockResolvedValue(undefined)
    deleteDesktops.mockResolvedValue(undefined)
    const user = await userService.createUser(
      { username: 'tester', password: 'original-password' },
      await administrator()
    )
    userId = user.id
    revoke.mockClear()
    clearVmOwners.mockClear()
    clearWorkspaceOwners.mockClear()
    deleteDesktops.mockClear()
    writes.mockClear()
  })

  afterEach(async () => {
    resetDatabaseForTests()
    vi.unstubAllEnvs()
    await rm(directory, { recursive: true, force: true })
  })

  it('revokes viewers once, after the disabled state commits', async () => {
    const observed: boolean[] = []
    revoke.mockImplementation(async () => {
      observed.push((await userService.getUserById(userId))!.disabled)
    })
    await expect(setUsersDisabledAction([userId], true)).resolves.toMatchObject({
      ok: true,
      data: [{ ok: true, data: { disabled: true } }]
    })
    // The managed, the console, the container, the remote desktop and the live event step each revoke once.
    expect(observed).toEqual([true, true, true, true, true])
    expect(hasPendingViewerRevocation(userId)).toBe(false)
  })

  it('records the pending revocation in the same write as the disabled flag', async () => {
    revoke.mockImplementation(async () => {
      expect(hasPendingViewerRevocation(userId)).toBe(true)
    })
    await setUsersDisabledAction([userId], true)
    expect(writes).toHaveBeenCalledOnce()
    const [file, revocation] = writes.mock.calls[0]
    expect(file.users.find(user => user.id === userId)?.disabled).toBe(true)
    expect(revocation).toMatchObject({ kind: 'viewer-revocation', userIds: [userId] })
    expect(revoke).toHaveBeenCalledTimes(5)
  })

  it('does not revoke viewers for a name or avatar edit', async () => {
    await expect(updateUserAction(userId, { name: 'Renamed', avatarDataUrl: null })).resolves.toMatchObject({
      ok: true,
      data: { name: 'Renamed' }
    })
    expect(writes.mock.calls[0][1]).toBeUndefined()
    expect(revoke).not.toHaveBeenCalled()
    expect(recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ details: { viewerRevocation: 'complete' } })
    )
  })

  it('revokes viewers when an administrator resets the password or changes group order', async () => {
    const group = await userService.createGroup({ name: 'Second' }, await administrator())
    await updateUserAction(userId, { password: 'reset-password-1' })
    expect(revoke).toHaveBeenLastCalledWith([userId], expect.any(AbortSignal), 'events')
    await updateUserAction(userId, { groupIds: ['users', group.id] })
    await updateUserAction(userId, { groupIds: [group.id, 'users'] })
    expect(revoke).toHaveBeenCalledTimes(15)
  })

  it('commits the change and leaves a pending revocation when the orchestrator is unavailable', async () => {
    revoke.mockRejectedValue(new Error('unavailable'))
    await expect(setUsersDisabledAction([userId], true)).resolves.toMatchObject({
      ok: true,
      data: [{ ok: true, data: { disabled: true } }]
    })
    expect((await userService.getUserById(userId))?.disabled).toBe(true)
    expect(hasPendingViewerRevocation(userId)).toBe(true)
    expect(recordAuditEvent).toHaveBeenCalledWith(expect.objectContaining({ details: { viewerRevocation: 'pending' } }))
  })

  it('releases the account queue before the orchestrator answers', async () => {
    const entered = Promise.withResolvers<void>()
    const proceed = Promise.withResolvers<void>()
    revoke.mockImplementationOnce(async () => {
      entered.resolve()
      await proceed.promise
    })
    const disabling = setUsersDisabledAction([userId], true)
    await entered.promise
    try {
      // Another account write finishes while the revocation call is still open.
      await expect(updateUserAction('admin', { name: 'Still writable' })).resolves.toMatchObject({ ok: true })
    } finally {
      proceed.resolve()
    }
    await expect(disabling).resolves.toMatchObject({ ok: true })
  })

  it('resumes post-commit revocation after reopening SQLite', async () => {
    revoke.mockRejectedValueOnce(new Error('unavailable'))
    await expect(setUsersDisabledAction([userId], true)).resolves.toMatchObject({ ok: true })
    expect(hasPendingViewerRevocation(userId)).toBe(true)

    resetDatabaseForTests()
    revoke.mockResolvedValue(undefined)
    await runDueWebMaintenance(Date.now() + 60_000)
    // The other steps finished in the first run, so only the managed step ran again.
    expect(revoke).toHaveBeenCalledTimes(6)
    expect(revoke).toHaveBeenLastCalledWith([userId], expect.any(AbortSignal), 'managed')
    expect(hasPendingViewerRevocation(userId)).toBe(false)
    expect(hasPendingViewerRevocation(userId, 'vm-console')).toBe(false)
    expect(hasPendingViewerRevocation(userId, 'container-workspace')).toBe(false)
  })

  it('clears the ownership of machines and deletes the remote desktops of a deleted account, and only then', async () => {
    await setUsersDisabledAction([userId], true)
    expect(clearVmOwners).not.toHaveBeenCalled()
    expect(clearWorkspaceOwners).not.toHaveBeenCalled()
    expect(deleteDesktops).not.toHaveBeenCalled()

    await expect(deleteUsersAction([userId])).resolves.toMatchObject({ ok: true, data: [{ ok: true }] })
    expect(clearVmOwners).toHaveBeenCalledExactlyOnceWith([userId], expect.any(AbortSignal))
    expect(clearWorkspaceOwners).toHaveBeenCalledExactlyOnceWith([userId], expect.any(AbortSignal))
    expect(deleteDesktops).toHaveBeenCalledExactlyOnceWith([userId], expect.any(AbortSignal))
    expect((await readUsersFile()).users.some(user => user.id === userId)).toBe(false)
  })

  it.each([
    ['virtual machines', clearVmOwners, clearWorkspaceOwners],
    ['containers', clearWorkspaceOwners, deleteDesktops],
    ['remote desktops', deleteDesktops, clearVmOwners]
  ])('retries the step for the %s of a deleted account without repeating the others', async (_, failing, finished) => {
    failing.mockRejectedValueOnce(new Error('unavailable'))
    await expect(deleteUsersAction([userId])).resolves.toMatchObject({ ok: true })
    expect(revoke).toHaveBeenCalledTimes(5)
    expect(pendingJobs()).toHaveLength(1)

    resetDatabaseForTests()
    revoke.mockClear()
    await runDueWebMaintenance(Date.now() + 60_000)

    expect(failing).toHaveBeenCalledTimes(2)
    expect(failing).toHaveBeenLastCalledWith([userId], expect.any(AbortSignal))
    expect(finished).toHaveBeenCalledOnce()
    expect(revoke).not.toHaveBeenCalled()
    expect(pendingJobs()).toEqual([])
  })

  it('retries the external provider independently after managed revocation completes', async () => {
    vi.stubEnv('EXTERNAL_ADB_BROKER_SECRET', 'test-broker-secret')
    revoke.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('broker unavailable'))

    await expect(setUsersDisabledAction([userId], true)).resolves.toMatchObject({ ok: true })
    expect(hasPendingViewerRevocation(userId, 'managed')).toBe(false)
    expect(hasPendingViewerRevocation(userId, 'external')).toBe(true)

    resetDatabaseForTests()
    revoke.mockClear()
    await runDueWebMaintenance(Date.now() + 60_000)
    expect(revoke).toHaveBeenCalledExactlyOnceWith([userId], expect.any(AbortSignal), 'external')
    expect(hasPendingViewerRevocation(userId, 'external')).toBe(false)
  })

  it.each(['vm-console', 'container-workspace', 'remote-desktop'] as const)(
    'retries the %s step alone, and keeps it refused until then',
    async step => {
      revoke.mockImplementation(async (_ids, _signal, kind) => {
        if (kind === step) throw new Error('orchestrator unavailable')
      })

      await expect(setUsersDisabledAction([userId], true)).resolves.toMatchObject({ ok: true })
      expect(hasPendingViewerRevocation(userId, 'managed')).toBe(false)
      expect(hasPendingViewerRevocation(userId, step)).toBe(true)

      resetDatabaseForTests()
      revoke.mockReset().mockResolvedValue(undefined)
      await runDueWebMaintenance(Date.now() + 60_000)
      expect(revoke).toHaveBeenCalledExactlyOnceWith([userId], expect.any(AbortSignal), step)
      expect(hasPendingViewerRevocation(userId, step)).toBe(false)
      expect(pendingJobs()).toEqual([])
    }
  )

  it('runs the later steps for a job queued in the legacy format, before they existed', async () => {
    getDatabase()
      .prepare(
        `INSERT INTO web_maintenance_jobs (id, kind, device_id, user_ids_json, request_id, created_at, next_attempt_at)
         VALUES ('legacy', 'viewer-revocation', NULL, ?, 'request', 1, 1)`
      )
      .run(JSON.stringify([userId]))
    expect(hasPendingViewerRevocation(userId, 'vm-console')).toBe(true)

    await runDueWebMaintenance(Date.now() + 60_000)

    expect(revoke.mock.calls.map(call => [call[0], call[2]])).toEqual([
      [[userId], 'managed'],
      [[userId], 'vm-console'],
      [[userId], 'container-workspace'],
      [[userId], 'remote-desktop'],
      [[userId], 'events']
    ])
    expect(hasPendingViewerRevocation(userId, 'vm-console')).toBe(false)
    expect(pendingJobs()).toEqual([])
  })

  it('runs the steps that did not exist when a job was stored, without repeating the others', async () => {
    getDatabase()
      .prepare(
        `INSERT INTO web_maintenance_jobs (id, kind, device_id, user_ids_json, request_id, created_at, next_attempt_at)
         VALUES ('older', 'viewer-revocation', NULL, ?, 'request', 1, 1)`
      )
      .run(JSON.stringify({ userIds: [userId], completed: ['managed', 'external', 'vm-console'] }))
    expect(hasPendingViewerRevocation(userId, 'container-workspace')).toBe(true)
    expect(hasPendingViewerRevocation(userId, 'events')).toBe(true)

    await runDueWebMaintenance(Date.now() + 60_000)

    expect(revoke.mock.calls.map(call => [call[0], call[2]])).toEqual([
      [[userId], 'container-workspace'],
      [[userId], 'remote-desktop'],
      [[userId], 'events']
    ])
    expect(hasPendingViewerRevocation(userId, 'events')).toBe(false)
    expect(pendingJobs()).toEqual([])
  })

  it('commits the revocation of open screens with the sign-out of every account', async () => {
    const revocation = createViewerRevocationJob([userId, 'admin'])
    revoke.mockRejectedValue(new Error('unavailable'))

    revokeAllAccountSessions(revocation)

    expect(hasPendingViewerRevocation(userId, 'vm-console')).toBe(true)
    expect(hasPendingViewerRevocation(userId, 'container-workspace')).toBe(true)
    expect(await finishViewerRevocation(revocation)).toBe(false)
    revoke.mockResolvedValue(undefined)
    expect(await finishViewerRevocation(revocation)).toBe(true)
    expect(revoke).toHaveBeenLastCalledWith([userId, 'admin'], expect.any(AbortSignal), 'events')
    expect(hasPendingViewerRevocation(userId, 'vm-console')).toBe(false)
    expect(hasPendingViewerRevocation(userId, 'container-workspace')).toBe(false)
  })

  it('revokes consoles when a required password change completes', async () => {
    const created = await userService.createUser(
      { username: 'fresh', password: 'original-password' },
      await administrator()
    )
    revoke.mockClear()

    await userService.completeRequiredPasswordChange(created.id, 'original-password', 'replacement-password')

    expect(revoke).toHaveBeenLastCalledWith([created.id], expect.any(AbortSignal), 'events')
    expect(hasPendingViewerRevocation(created.id, 'vm-console')).toBe(false)
  })

  it('revokes group members together on a permission change but not on a rename', async () => {
    const group = await userService.createGroup({ name: 'Viewer group' }, await administrator())
    await userService.updateUser(userId, { groupIds: [group.id] }, await administrator())
    const other = await userService.createUser(
      { username: 'second', password: 'original-password', groupIds: [group.id] },
      await administrator()
    )
    revoke.mockClear()
    await expect(updateUserGroupAction(group.id, { name: 'Updated', description: 'Text' })).resolves.toMatchObject({
      ok: true
    })
    expect(revoke).not.toHaveBeenCalled()

    await expect(
      updateUserGroupAction(group.id, { permissions: { 'applications:control-viewer': true } })
    ).resolves.toMatchObject({ ok: true })
    expect(revoke).toHaveBeenCalledTimes(5)
    expect(revoke.mock.calls[0][0]).toEqual(expect.arrayContaining([userId, other.id]))
  })

  it('resolves group members after earlier account mutations have committed', async () => {
    const group = await userService.createGroup({ name: 'Viewer group' }, await administrator())
    const started = Promise.withResolvers<void>()
    const proceed = Promise.withResolvers<void>()
    const enrollment = mutateUsersFile(async file => {
      started.resolve()
      await proceed.promise
      const account = file.users.find(user => user.id === userId)!
      account.groupIds.push(group.id)
    })
    await started.promise
    const edit = updateUserGroupAction(group.id, { permissions: { 'applications:control-viewer': true } })
    proceed.resolve()
    await enrollment
    await expect(edit).resolves.toMatchObject({ ok: true })
    expect(revoke.mock.calls.map(call => [call[0], call[2]])).toEqual([
      [[userId], 'managed'],
      [[userId], 'vm-console'],
      [[userId], 'container-workspace'],
      [[userId], 'remote-desktop'],
      [[userId], 'events']
    ])
  })

  it('validates a rejected last-administrator change before recording a revocation', async () => {
    await expect(updateUserAction('admin', { groupIds: [] })).resolves.toMatchObject({
      ok: false,
      error: { code: 'conflict' }
    })
    expect(revoke).not.toHaveBeenCalled()
    expect(hasPendingViewerRevocation('admin')).toBe(false)
  })

  it('rejects malformed action input before it reaches the account services', async () => {
    await expect(setUsersDisabledAction([], true)).resolves.toMatchObject({ ok: false, error: { code: 'validation' } })
    await expect(setUsersDisabledAction([userId], 'yes' as unknown as boolean)).resolves.toMatchObject({
      ok: false,
      error: { code: 'validation' }
    })
    await expect(updateUserAction(userId, { groupIds: 'admins' as unknown as string[] })).resolves.toMatchObject({
      ok: false,
      error: { code: 'validation' }
    })
    expect(writes).not.toHaveBeenCalled()
  })

  it('rejects an already authenticated actor demoted while their command is queued', async () => {
    const actor = await userService.createUser(
      { username: 'departing-admin', password: 'original-password', groupIds: ['admins'] },
      await administrator()
    )
    await userService.completeRequiredPasswordChange(actor.id, 'original-password', 'replacement-password')
    // Hold the account queue so the demotion and the creation wait behind it in order.
    const entered = Promise.withResolvers<void>()
    const proceed = Promise.withResolvers<void>()
    const holder = mutateUsersFile(async () => {
      entered.resolve()
      await proceed.promise
    })
    await entered.promise
    const demotion = updateUserAction(actor.id, { groupIds: ['users'] })
    // The action enqueues its change as soon as its own authorization resolves, before this continuation runs.
    await vi.waitFor(() => expect(requireAdminUser).toHaveBeenCalledOnce())
    await vi.mocked(requireAdminUser).mock.results[0].value
    const authenticated = Promise.withResolvers<void>()
    vi.mocked(requireAdminUser).mockImplementationOnce(async () => {
      const admin = await currentAdmin(actor.id)
      authenticated.resolve()
      return admin
    })
    const creation = createUserAction({ username: 'new-admin', password: 'original-password', groupIds: ['admins'] })
    try {
      await authenticated.promise
    } finally {
      proceed.resolve()
    }
    await holder

    await expect(demotion).resolves.toMatchObject({ ok: true, data: { isPlatformAdmin: false } })
    await expect(creation).resolves.toMatchObject({ ok: false, error: { code: 'forbidden' } })
    expect((await readUsersFile()).users.some(user => user.username === 'new-admin')).toBe(false)
  })

  describe('bulk changes', () => {
    it('disables several accounts in one write with one revocation job', async () => {
      const other = await userService.createUser(
        { username: 'second', password: 'original-password' },
        await administrator()
      )
      writes.mockClear()
      revoke.mockRejectedValue(new Error('unavailable'))
      await expect(setUsersDisabledAction([userId, other.id], true)).resolves.toMatchObject({
        ok: true,
        data: [
          { ok: true, data: { id: userId, disabled: true } },
          { ok: true, data: { id: other.id, disabled: true } }
        ]
      })
      expect(writes).toHaveBeenCalledOnce()
      expect(pendingJobs()).toEqual([expect.objectContaining({ userIds: [userId, other.id] })])
    })

    it('reports refused accounts and commits the rest', async () => {
      await expect(setUsersDisabledAction([userId, 'missing', 'admin'], true)).resolves.toMatchObject({
        ok: true,
        data: [
          { ok: true, data: { disabled: true } },
          { ok: false, error: { code: 'not_found' } },
          { ok: false, error: { code: 'conflict' } }
        ]
      })
      expect(writes).toHaveBeenCalledOnce()
      expect((await userService.getUserById('admin'))?.disabled).toBe(false)
      expect(revoke.mock.calls.map(call => [call[0], call[2]])).toEqual([
        [[userId], 'managed'],
        [[userId], 'vm-console'],
        [[userId], 'container-workspace'],
        [[userId], 'remote-desktop'],
        [[userId], 'events']
      ])
      expect(recordAuditEvent).toHaveBeenCalledOnce()
    })

    it('deletes several accounts and groups in one write each', async () => {
      const other = await userService.createUser(
        { username: 'second', password: 'original-password' },
        await administrator()
      )
      const groups = await Promise.all(
        ['One', 'Two'].map(async name => userService.createGroup({ name }, await administrator()))
      )
      writes.mockClear()

      await expect(deleteUsersAction([userId, other.id])).resolves.toMatchObject({
        ok: true,
        data: [{ ok: true }, { ok: true }]
      })
      await expect(deleteUserGroupsAction([...groups.map(group => group.id), 'users'])).resolves.toMatchObject({
        ok: true,
        data: [{ ok: true }, { ok: true }, { ok: false, error: { code: 'conflict' } }]
      })
      expect(writes).toHaveBeenCalledTimes(2)
      const file = await readUsersFile()
      expect(file.users.map(user => user.id)).toEqual(['admin'])
      expect(file.groups.map(group => group.id)).not.toContain(groups[0].id)
    })
  })
})
