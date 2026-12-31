import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import en from '@/i18n/messages/en/errors.json'
import { PublicActionError } from '@/server/errors/public-action-error'
import { fullPermissions, type PermissionMap } from '@/shared/permissions/permissions'
import { accountContext, machineSummary, virtualMachineHostStatus } from '@/test/orchestrator-fixtures'
import { getCurrentUserContext } from '../../current-user'
import { requireFeature } from '../../features'
import {
  createVirtualMachineSnapshotAction,
  deleteVirtualMachineSnapshotAction,
  pauseVirtualMachineAction,
  rebootVirtualMachineAction,
  resetVirtualMachineAction,
  resumeVirtualMachineAction,
  revertVirtualMachineSnapshotAction,
  setUpVirtualMachineConsoleAction,
  setVirtualMachineAutostartAction,
  setVirtualMachineKeyboardLayoutAction,
  shutdownVirtualMachineAction,
  shutdownVirtualMachinesAction,
  startVirtualMachineAction,
  startVirtualMachinesAction,
  updateVirtualMachineDetailsAction,
  takeVirtualMachineClipboardAction
} from './machine-actions'

vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }))
vi.mock('../../current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('../../features', () => ({ requireFeature: vi.fn() }))

const hostId = 'lab-1'
const uuid = '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01'
const hostStatus = virtualMachineHostStatus({ hostId })
const machine = machineSummary({ hostId, uuid })
const fetchMock = vi.fn()

const permissionsFor = (...ids: string[]) => Object.fromEntries(ids.map(id => [id, true])) as unknown as PermissionMap

const signIn = ({
  admin = false,
  permissions = fullPermissions,
  maxOpenApps = null
}: { admin?: boolean; permissions?: PermissionMap; maxOpenApps?: number | null } = {}) =>
  vi
    .mocked(getCurrentUserContext)
    .mockResolvedValue(accountContext({ isPlatformAdmin: admin, permissions, quotas: { maxOpenApps } }))

const answer = (body: unknown, status = 200) => fetchMock.mockResolvedValueOnce(Response.json(body, { status }))
const answerWithMachine = () => answer({ host: hostStatus, machine })

const lastCall = () => {
  const [url, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit]
  return { url: new URL(url), init, headers: new Headers(init.headers) }
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('fetch', fetchMock)
  vi.mocked(requireFeature).mockResolvedValue(undefined)
  signIn()
})
afterEach(() => vi.unstubAllGlobals())

const lifecycleCases = [
  ['start', startVirtualMachineAction, 'virtual-machines:start'],
  ['resume', resumeVirtualMachineAction, 'virtual-machines:start'],
  ['shutdown', shutdownVirtualMachineAction, 'virtual-machines:stop'],
  ['pause', pauseVirtualMachineAction, 'virtual-machines:stop'],
  ['reboot', rebootVirtualMachineAction, 'virtual-machines:restart'],
  ['reset', resetVirtualMachineAction, 'virtual-machines:restart']
] as const

describe('lifecycle actions', () => {
  it.each(lifecycleCases)('posts %s and returns the machine read again', async (name, action) => {
    answerWithMachine()
    const result = await action({ hostId, uuid })
    expect(result).toMatchObject({ ok: true, data: { machine: { uuid, state: 'running' } } })
    expect(lastCall().url.pathname).toBe(`/api/v1/virtual-machines/hosts/${hostId}/machines/${uuid}/actions/${name}`)
    expect(lastCall().init.method).toBe('POST')
  })

  it.each([
    ['start', startVirtualMachinesAction],
    ['shutdown', shutdownVirtualMachinesAction]
  ] as const)('posts %s for each of several machines and answers in order', async (name, action) => {
    const other = '7a3d6e2b-4c9f-4d58-8b21-6f3e8a9c0d12'
    fetchMock.mockImplementation(async (url: string) =>
      url.includes(other)
        ? Response.json({ code: 'invalid_state', message: 'x' }, { status: 409 })
        : Response.json({ host: hostStatus, machine })
    )
    expect(
      await action([
        { hostId, uuid: other },
        { hostId, uuid }
      ])
    ).toMatchObject({
      ok: true,
      data: [
        { ok: false, error: { status: 409 } },
        { ok: true, data: { machine: { uuid } } }
      ]
    })
    expect(fetchMock.mock.calls.map(([url]) => new URL(url as string).pathname)).toEqual(
      [other, uuid].map(id => `/api/v1/virtual-machines/hosts/${hostId}/machines/${id}/actions/${name}`)
    )
  })

  it('refuses each machine of a bulk action without the permission', async () => {
    signIn({ permissions: permissionsFor('virtual-machines:view') })
    expect(await startVirtualMachinesAction([{ hostId, uuid }])).toMatchObject({
      ok: true,
      data: [{ ok: false, error: { code: 'forbidden', status: 403 } }]
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each(lifecycleCases)('%s needs its permission and view', async (_name, action, permission) => {
    signIn({ permissions: permissionsFor('virtual-machines:view') })
    expect(await action({ hostId, uuid })).toMatchObject({ ok: false, error: { code: 'forbidden', status: 403 } })
    signIn({ permissions: permissionsFor(permission) })
    expect(await action({ hostId, uuid })).toMatchObject({ ok: false, error: { code: 'forbidden' } })
    expect(fetchMock).not.toHaveBeenCalled()

    signIn({ permissions: permissionsFor('virtual-machines:view', permission) })
    answerWithMachine()
    expect(await action({ hostId, uuid })).toMatchObject({ ok: true })
  })

  it.each(lifecycleCases)('%s checks the account before the input', async (_name, action, permission) => {
    signIn({ permissions: permissionsFor('virtual-machines:view') })
    expect(await action({ hostId: 'bad host!', uuid: 'not-a-uuid' })).toMatchObject({
      ok: false,
      error: { code: 'forbidden' }
    })
    signIn({ permissions: permissionsFor('virtual-machines:view', permission) })
    expect(await action({ hostId: 'bad host!', uuid: 'not-a-uuid' })).toMatchObject({
      ok: false,
      error: { code: 'validation' }
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('grants an administrator every action without stored permissions', async () => {
    signIn({ admin: true, permissions: {} as PermissionMap })
    answerWithMachine()
    expect(await shutdownVirtualMachineAction({ hostId, uuid })).toMatchObject({ ok: true })
  })

  it.each(lifecycleCases)('%s answers 404 while the feature is off', async (_name, action) => {
    vi.mocked(requireFeature).mockRejectedValue(
      new PublicActionError('Feature unavailable.', { code: 'not_found', status: 404 })
    )
    expect(await action({ hostId, uuid })).toMatchObject({ ok: false, error: { code: 'not_found', status: 404 } })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('scopes an account to the machines it owns and an administrator to all', async () => {
    answerWithMachine()
    await startVirtualMachineAction({ hostId, uuid })
    expect(lastCall().headers.get('x-rebroid-vm-user')).toBe('user-1')
    expect(lastCall().headers.get('x-rebroid-vm-scope')).toBe('owner')

    signIn({ admin: true })
    answerWithMachine()
    await startVirtualMachineAction({ hostId, uuid })
    expect(lastCall().headers.get('x-rebroid-vm-scope')).toBe('all')
  })

  it('passes the open-machine limit on start and resume only', async () => {
    signIn({ maxOpenApps: 2 })
    for (const [name, action] of lifecycleCases) {
      answerWithMachine()
      await action({ hostId, uuid })
      expect(lastCall().headers.get('x-rebroid-max-open-apps'), name).toBe(
        name === 'start' || name === 'resume' ? '2' : null
      )
    }
  })

  it('sends no limit header for an account without one', async () => {
    answerWithMachine()
    await startVirtualMachineAction({ hostId, uuid })
    expect(lastCall().headers.has('x-rebroid-max-open-apps')).toBe(false)
  })

  it('maps the open-machine limit to a conflict with its own copy', async () => {
    answer({ message: 'Limit 2', code: 'open_machine_quota_exceeded' }, 409)
    const result = await startVirtualMachineAction({ hostId, uuid })
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'conflict', status: 409, message: en.orchestrator.open_machine_quota_exceeded }
    })
  })

  it('maps a restore in progress to a conflict', async () => {
    answer({ message: 'Restore running', code: 'restore_in_progress' }, 409)
    expect(await startVirtualMachineAction({ hostId, uuid })).toMatchObject({
      ok: false,
      error: {
        code: 'conflict',
        status: 409,
        message: 'A restore is in progress. Try again after Rebroid restarts.'
      }
    })
  })

  it('maps any other 409 to a conflict', async () => {
    answer({ message: 'Machine is not running.' }, 409)
    expect(await shutdownVirtualMachineAction({ hostId, uuid })).toMatchObject({
      ok: false,
      error: { code: 'conflict', status: 409 }
    })
  })

  it('maps an unavailable host to upstream_unavailable', async () => {
    answer({ message: 'Host unreachable', code: 'host_unavailable' }, 503)
    expect(await startVirtualMachineAction({ hostId, uuid })).toMatchObject({
      ok: false,
      error: { code: 'upstream_unavailable', status: 503 }
    })
  })

  it('maps a machine outside the account scope to not_found', async () => {
    answer({ message: 'Machine not found.' }, 404)
    expect(await rebootVirtualMachineAction({ hostId, uuid })).toMatchObject({
      ok: false,
      error: { code: 'not_found', status: 404 }
    })
  })

  it('rejects an invalid machine id before calling the orchestrator', async () => {
    expect(await startVirtualMachineAction({ hostId, uuid: 'not-a-uuid' })).toMatchObject({
      ok: false,
      error: { code: 'validation' }
    })
    expect(await startVirtualMachineAction({ hostId: '..', uuid })).toMatchObject({
      ok: false,
      error: { code: 'validation' }
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('autostart', () => {
  it('puts the flag and needs change-autostart', async () => {
    signIn({ permissions: permissionsFor('virtual-machines:view') })
    expect(await setVirtualMachineAutostartAction({ hostId, uuid, enabled: true })).toMatchObject({
      ok: false,
      error: { code: 'forbidden' }
    })

    signIn({ permissions: permissionsFor('virtual-machines:view', 'virtual-machines:change-autostart') })
    answerWithMachine()
    expect(await setVirtualMachineAutostartAction({ hostId, uuid, enabled: true })).toMatchObject({ ok: true })
    expect(lastCall().url.pathname).toBe(`/api/v1/virtual-machines/hosts/${hostId}/machines/${uuid}/autostart`)
    expect(lastCall().init.method).toBe('PUT')
    expect(JSON.parse(lastCall().init.body as string)).toEqual({ enabled: true })
  })

  it('rejects a non-boolean flag', async () => {
    expect(
      await setVirtualMachineAutostartAction({ hostId, uuid, enabled: 'yes' as unknown as boolean })
    ).toMatchObject({
      ok: false,
      error: { code: 'validation' }
    })
  })
})

describe('snapshots', () => {
  const snapshot = {
    name: 'before',
    description: 'd',
    createdAtMs: 1,
    state: 'shutoff',
    parent: null,
    current: true,
    memory: 'none',
    disks: []
  }

  it('posts the name and the trimmed description', async () => {
    answer(snapshot)
    expect(
      await createVirtualMachineSnapshotAction({ hostId, uuid, snapshot: { name: 'before', description: ' d ' } })
    ).toMatchObject({ ok: true, data: snapshot })
    expect(lastCall().url.pathname).toBe(`/api/v1/virtual-machines/hosts/${hostId}/machines/${uuid}/snapshots`)
    expect(JSON.parse(lastCall().init.body as string)).toEqual({ name: 'before', description: 'd' })
  })

  it.each([
    ['a long name', { name: 'x'.repeat(65) }, 'snapshot.name'],
    ['a long description', { name: 'x', description: 'x'.repeat(501) }, 'snapshot.description'],
    ['an unknown field', { name: 'x', memory: true }, 'snapshot.memory']
  ])('rejects %s', async (_label, input, field) => {
    expect(await createVirtualMachineSnapshotAction({ hostId, uuid, snapshot: input })).toMatchObject({
      ok: false,
      error: { code: 'validation', fieldErrors: { [field]: [expect.any(String)] } }
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('rejects a name in the path that no snapshot can have', async () => {
    expect(await revertVirtualMachineSnapshotAction({ hostId, uuid, name: '-x' })).toMatchObject({
      ok: false,
      error: { code: 'validation' }
    })
    expect(await deleteVirtualMachineSnapshotAction({ hostId, uuid, name: 'a/b' })).toMatchObject({
      ok: false,
      error: { code: 'validation' }
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('machine details', () => {
  const annotation = {
    hostId,
    uuid,
    ownerUserId: 'user-1',
    tags: ['a'],
    note: 'n',
    displayName: 'Build',
    icon: 'linux'
  }

  it('puts only the fields given and needs edit-details', async () => {
    signIn({ permissions: permissionsFor('virtual-machines:view', 'virtual-machines:start') })
    expect(await updateVirtualMachineDetailsAction({ hostId, uuid, details: { note: 'n' } })).toMatchObject({
      ok: false,
      error: { code: 'forbidden' }
    })

    signIn({ permissions: permissionsFor('virtual-machines:view', 'virtual-machines:edit-details') })
    answer(annotation)
    const result = await updateVirtualMachineDetailsAction({
      hostId,
      uuid,
      details: {
        displayName: ' Build ',
        icon: 'linux',
        tags: [' a '],
        note: 'n'
      }
    })
    expect(result).toMatchObject({ ok: true, data: { displayName: 'Build', icon: 'linux' } })
    expect(lastCall().url.pathname).toBe(`/api/v1/virtual-machines/hosts/${hostId}/machines/${uuid}/metadata`)
    expect(JSON.parse(lastCall().init.body as string)).toEqual({
      displayName: 'Build',
      icon: 'linux',
      tags: ['a'],
      note: 'n'
    })
  })

  it('clears the display name and icon with null', async () => {
    answer({ ...annotation, displayName: null, icon: null })
    await updateVirtualMachineDetailsAction({ hostId, uuid, details: { displayName: null, icon: null } })
    expect(JSON.parse(lastCall().init.body as string)).toEqual({ displayName: null, icon: null })
  })

  it.each([
    ['nothing to change', {}],
    ['an unknown icon', { icon: 'beos' }],
    ['a blank name', { displayName: '   ' }],
    ['a long name', { displayName: 'x'.repeat(65) }],
    ['too many tags', { tags: Array.from({ length: 21 }, (_, index) => `t${index}`) }],
    ['a long tag', { tags: ['x'.repeat(33)] }],
    ['a long note', { note: 'x'.repeat(2001) }],
    ['an unknown field', { owner: 'user-2' }]
  ])('rejects %s', async (_label, details) => {
    const result = await updateVirtualMachineDetailsAction({ hostId, uuid, details: details as never })
    expect(result).toMatchObject({ ok: false, error: { code: 'validation' } })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('console actions', () => {
  it('sets up the console and needs configure-console', async () => {
    signIn({ permissions: permissionsFor('virtual-machines:view') })
    expect(await setUpVirtualMachineConsoleAction({ hostId, uuid })).toMatchObject({
      ok: false,
      error: { code: 'forbidden' }
    })

    signIn({ permissions: permissionsFor('virtual-machines:view', 'virtual-machines:configure-console') })
    answer({ appliesAt: 'next-start' })
    expect(await setUpVirtualMachineConsoleAction({ hostId, uuid })).toMatchObject({
      ok: true,
      data: { appliesAt: 'next-start' }
    })
    expect(lastCall().url.pathname).toBe(`/api/v1/virtual-machines/hosts/${hostId}/machines/${uuid}/console/setup`)
    expect(lastCall().init.method).toBe('POST')
  })

  it('moves the clipboard to the console', async () => {
    answer({ appliesAt: 'next-start' })
    expect(await takeVirtualMachineClipboardAction({ hostId, uuid })).toMatchObject({
      ok: true,
      data: { appliesAt: 'next-start' }
    })
    expect(lastCall().url.pathname).toBe(`/api/v1/virtual-machines/hosts/${hostId}/machines/${uuid}/console/clipboard`)
    expect(lastCall().init.method).toBe('POST')
  })

  it('maps a transient machine to a validation failure', async () => {
    answer({ message: 'Transient machine.' }, 422)
    expect(await setUpVirtualMachineConsoleAction({ hostId, uuid })).toMatchObject({
      ok: false,
      error: { code: 'validation', status: 422 }
    })
  })

  it('sets the keyboard layout', async () => {
    answer({ keyboardLayout: 'pl' })
    expect(await setVirtualMachineKeyboardLayoutAction({ hostId, uuid, keyboardLayout: 'pl' })).toMatchObject({
      ok: true,
      data: { keyboardLayout: 'pl' }
    })
    expect(lastCall().url.pathname).toBe(`/api/v1/virtual-machines/hosts/${hostId}/machines/${uuid}/console/settings`)
    expect(JSON.parse(lastCall().init.body as string)).toEqual({ keyboardLayout: 'pl' })
  })

  it('needs configure-console for the layout and rejects an unknown one', async () => {
    signIn({ permissions: permissionsFor('virtual-machines:view', 'virtual-machines:open-console') })
    expect(await setVirtualMachineKeyboardLayoutAction({ hostId, uuid, keyboardLayout: 'pl' })).toMatchObject({
      ok: false,
      error: { code: 'forbidden' }
    })
    signIn()
    expect(await setVirtualMachineKeyboardLayoutAction({ hostId, uuid, keyboardLayout: 'xx' as never })).toMatchObject({
      ok: false,
      error: { code: 'validation' }
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
