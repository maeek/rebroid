import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fullPermissions, type PermissionMap } from '@/shared/permissions/permissions'
import { accountContext, machineSummary, virtualMachineHostStatus } from '@/test/orchestrator-fixtures'
import { getCurrentUserContext } from '../../current-user'
import { requireFeature } from '../../features'
import {
  pauseVirtualMachineAction,
  rebootVirtualMachineAction,
  resetVirtualMachineAction,
  resumeVirtualMachineAction,
  setUpVirtualMachineConsoleAction,
  shutdownVirtualMachineAction,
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

const lifecycleCases = [
  ['start', startVirtualMachineAction, 'virtual-machines:start'],
  ['resume', resumeVirtualMachineAction, 'virtual-machines:start'],
  ['shutdown', shutdownVirtualMachineAction, 'virtual-machines:stop'],
  ['pause', pauseVirtualMachineAction, 'virtual-machines:stop'],
  ['reboot', rebootVirtualMachineAction, 'virtual-machines:restart'],
  ['reset', resetVirtualMachineAction, 'virtual-machines:restart']
] as const

describe('lifecycle actions', () => {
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

  it('grants an administrator every action without stored permissions', async () => {
    signIn({ admin: true, permissions: {} as PermissionMap })
    answerWithMachine()
    expect(await shutdownVirtualMachineAction({ hostId, uuid })).toMatchObject({ ok: true })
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

  it('clears the display name and icon with null', async () => {
    answer({ ...annotation, displayName: null, icon: null })
    await updateVirtualMachineDetailsAction({ hostId, uuid, details: { displayName: null, icon: null } })
    expect(JSON.parse(lastCall().init.body as string)).toEqual({ displayName: null, icon: null })
  })
})

describe('console actions', () => {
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
})
