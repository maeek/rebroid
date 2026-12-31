import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fullPermissions, type PermissionMap } from '@/shared/permissions/permissions'
import { accountContext } from '@/test/orchestrator-fixtures'
import { getCurrentUserContext } from '../../current-user'
import { requireFeature } from '../../features'
import { discardVirtualMachinePendingChangesAction, updateVirtualMachineDefinitionAction } from './machine-actions'

vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }))
vi.mock('../../current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('../../features', () => ({ requireFeature: vi.fn() }))

const hostId = 'lab-1'
const uuid = '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01'
const revision = 'a'.repeat(64)
const fetchMock = vi.fn()

const permissionsFor = (...ids: string[]) => Object.fromEntries(ids.map(id => [id, true])) as unknown as PermissionMap

const signIn = (permissions: PermissionMap = fullPermissions, admin = true) =>
  vi.mocked(getCurrentUserContext).mockResolvedValue(accountContext({ isPlatformAdmin: admin, permissions }))

const answer = (body: unknown, status = 200) => fetchMock.mockResolvedValueOnce(Response.json(body, { status }))

const lastCall = () => {
  const [url, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit]
  return { url: new URL(url), init, headers: new Headers(init.headers) }
}

const updated = {
  revision: 'b'.repeat(64),
  resources: { vcpus: 4, memoryMiB: 2048 },
  devices: [
    {
      id: 'disk:vda',
      kind: 'disk',
      summary: 'vda (disk, virtio): /images/a.qcow2',
      fields: { target: 'vda', readOnly: false, port: null },
      xml: '<disk/>'
    }
  ],
  persistent: true,
  running: true,
  appliesAt: 'next-start'
}

const change = {
  expectedRevision: revision,
  resources: { vcpus: 4, memoryMiB: 2048 },
  devices: [{ op: 'update' as const, id: 'disk:vda', fields: { bus: 'sata' } }]
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('fetch', fetchMock)
  vi.mocked(requireFeature).mockResolvedValue(undefined)
  signIn()
})
afterEach(() => vi.unstubAllGlobals())

describe('updateVirtualMachineDefinitionAction', () => {
  it('patches the definition and returns it with when it applies', async () => {
    answer(updated)
    const result = await updateVirtualMachineDefinitionAction({ hostId, uuid, change })
    expect(result).toMatchObject({ ok: true, data: { appliesAt: 'next-start', revision: updated.revision } })
    const call = lastCall()
    expect(call.url.pathname).toBe(`/api/v1/virtual-machines/hosts/${hostId}/machines/${uuid}/definition`)
    expect(call.init.method).toBe('PATCH')
    expect(JSON.parse(call.init.body as string)).toEqual(change)
    expect(call.headers.get('x-rebroid-vm-scope')).toBe('all')
  })

  it('lets an owner with the permissions edit, scoped to their own machines', async () => {
    signIn(
      permissionsFor('virtual-machines:view', 'virtual-machines:view-backend-details', 'virtual-machines:edit-details'),
      false
    )
    answer(updated)
    const result = await updateVirtualMachineDefinitionAction({ hostId, uuid, change })
    expect(result).toMatchObject({ ok: true })
    expect(lastCall().headers.get('x-rebroid-vm-scope')).toBe('owner')
  })

  it('needs the edit-details permission', async () => {
    signIn(permissionsFor('virtual-machines:view', 'virtual-machines:view-backend-details'), false)
    expect(await updateVirtualMachineDefinitionAction({ hostId, uuid, change })).toMatchObject({
      ok: false,
      error: { code: 'forbidden' }
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('rejects malformed input before calling the orchestrator', async () => {
    const badRevision = await updateVirtualMachineDefinitionAction({
      hostId,
      uuid,
      change: { ...change, expectedRevision: 'x' }
    })
    const badOp = await updateVirtualMachineDefinitionAction({
      hostId,
      uuid,
      change: {
        ...change,
        devices: [{ op: 'explode' as never }]
      }
    })
    const badMachine = await updateVirtualMachineDefinitionAction({ hostId, uuid: 'nope', change })
    for (const result of [badRevision, badOp, badMachine]) {
      expect(result).toMatchObject({ ok: false, error: { code: 'validation' } })
    }
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each([
    ['change.tuning.bootOrder', { tuning: { bootOrder: 'x'.repeat(16_385) } }],
    ['change.devices.0.more', { devices: [{ op: 'remove', id: 'disk:vda', more: 1 }] }],
    ['change.resources.more', { resources: { vcpus: 1, memoryMiB: 512, more: 1 } }]
  ])('names %s when it is not allowed', async (field, part) => {
    expect(
      await updateVirtualMachineDefinitionAction({ hostId, uuid, change: { ...change, ...part } as never })
    ).toMatchObject({
      ok: false,
      error: { code: 'validation', fieldErrors: { [field]: [expect.any(String)] } }
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('takes a stored tuning value that is longer than a change may send', async () => {
    const tuning = { bootOrder: 'x'.repeat(16_385) }
    answer({ ...updated, tuning })
    expect(await updateVirtualMachineDefinitionAction({ hostId, uuid, change })).toMatchObject({
      ok: true,
      data: { tuning }
    })
  })

  it('maps the refused parts to field errors keyed by device and field', async () => {
    answer(
      {
        code: 'definition_invalid',
        message: 'The change was refused.',
        errors: [
          { deviceId: 'disk:vda', field: 'bus', code: 'invalid' },
          { deviceId: 'draft-1', field: 'target', code: 'duplicate' },
          { deviceId: 'draft-1', field: 'target', code: 'duplicate' },
          { deviceId: 'disk:old', field: null, code: 'not_found' },
          { deviceId: null, field: 'vcpus', code: 'invalid' }
        ]
      },
      422
    )
    const result = await updateVirtualMachineDefinitionAction({ hostId, uuid, change })
    expect(result).toMatchObject({
      ok: false,
      error: {
        code: 'validation',
        status: 422,
        fieldErrors: {
          'disk:vda/bus': ['invalid'],
          'draft-1/target': ['duplicate'],
          'disk:old/': ['not_found'],
          '/vcpus': ['invalid']
        }
      }
    })
  })

  it('maps a stale revision to a conflict', async () => {
    answer({ code: 'definition_conflict', message: 'The machine’s definition changed since it was read.' }, 409)
    expect(await updateVirtualMachineDefinitionAction({ hostId, uuid, change })).toMatchObject({
      ok: false,
      error: { code: 'conflict', status: 409 }
    })
  })
})

describe('discardVirtualMachinePendingChangesAction', () => {
  it('sends the revision that was read', async () => {
    answer(updated)
    expect(await discardVirtualMachinePendingChangesAction({ hostId, uuid, expectedRevision: revision })).toMatchObject(
      { ok: true }
    )
    expect(lastCall().url.pathname).toBe(
      `/api/v1/virtual-machines/hosts/${hostId}/machines/${uuid}/definition/pending/discard`
    )
    expect(JSON.parse(lastCall().init.body as string)).toEqual({ expectedRevision: revision })
  })

  it('refuses another revision before calling the orchestrator', async () => {
    expect(await discardVirtualMachinePendingChangesAction({ hostId, uuid, expectedRevision: 'x' })).toMatchObject({
      ok: false,
      error: { code: 'validation', fieldErrors: { expectedRevision: expect.any(Array) } }
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
