import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GET as getMachines } from '@/app/api/bff/virtual-machines/machines/route'
import { accountContext, virtualMachineHostStatus } from '@/test/orchestrator-fixtures'
import { getCurrentUserContext } from '../../current-user'
import { requireFeature } from '../../features'
import {
  adoptVirtualMachineAction,
  assignVirtualMachineOwnerAction,
  releaseVirtualMachineAction
} from './adoption-actions'
import type { PermissionMap } from '@/shared/permissions/permissions'

vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('request-id') }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn() } }))
vi.mock('../../current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('../../features', () => ({ requireFeature: vi.fn() }))
vi.mock('@/server/users/virtual-machine-owners', () => ({
  canOwnVirtualMachines: vi.fn(async (id: string) => ['ada', 'grace'].includes(id))
}))

const hostId = 'lab-1'
const uuid = '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01'
const otherUuid = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const hostStatus = virtualMachineHostStatus({ hostId })

type Record = {
  uuid: string
  name: string
  ownerUserId: string | null
  displayName: string | null
  icon: string | null
}

/** A stand-in for the orchestrator's machine records: owner scope, the owner route and the metadata route. */
const fakeOrchestrator = (records: Record[], { failMetadata = false } = {}) =>
  vi.fn(async (input: string | URL, init: RequestInit = {}) => {
    const url = new URL(input)
    const headers = new Headers(init.headers)
    const method = init.method ?? 'GET'
    const annotation = (record: Record) => ({
      hostId,
      uuid: record.uuid,
      ownerUserId: record.ownerUserId,
      tags: [],
      note: '',
      displayName: record.displayName,
      icon: record.icon
    })
    if (url.pathname.endsWith('/virtual-machines/machines')) {
      const all = headers.get('x-rebroid-vm-scope') === 'all'
      const visible = records.filter(record => all || record.ownerUserId === headers.get('x-rebroid-vm-user'))
      return Response.json({
        hosts: [hostStatus],
        machines: visible.map(record => ({
          ...annotation(record),
          name: record.name,
          state: 'shutoff',
          stateReason: 'shutdown',
          vcpus: 2,
          memoryBytes: 1024,
          firmware: null,
          osIcon: null,
          autostart: false,
          persistent: true,
          restartNeeded: false
        }))
      })
    }
    const record = records.find(candidate => url.pathname.includes(candidate.uuid))
    if (!record || headers.get('x-rebroid-vm-scope') !== 'all') return Response.json({ message: 'no' }, { status: 404 })
    const body = JSON.parse(String(init.body)) as Partial<Record>
    if (method === 'PUT' && url.pathname.endsWith('/owner')) {
      record.ownerUserId = body.ownerUserId ?? null
      return Response.json(annotation(record))
    }
    if (method === 'PUT' && url.pathname.endsWith('/metadata')) {
      if (failMetadata) return Response.json({ message: 'Host went away.' }, { status: 503 })
      Object.assign(record, body)
      return Response.json(annotation(record))
    }
    return Response.json({ message: 'unexpected' }, { status: 500 })
  })

const signIn = (ownerUserId: string, isPlatformAdmin: boolean) =>
  vi.mocked(getCurrentUserContext).mockResolvedValue(
    accountContext({
      ownerUserId,
      isPlatformAdmin,
      permissions: { 'virtual-machines:view': true } as unknown as PermissionMap
    })
  )

const machinesFor = async (ownerUserId: string, isPlatformAdmin = false) => {
  signIn(ownerUserId, isPlatformAdmin)
  const response = await getMachines()
  const body = (await response.json()) as { data: { machines: { uuid: string; displayName: string | null }[] } }
  return body.data.machines
}

let records: Record[]

beforeEach(() => {
  vi.mocked(requireFeature).mockResolvedValue(undefined)
  records = [
    { uuid, name: 'build-vm', ownerUserId: null, displayName: null, icon: null },
    { uuid: otherUuid, name: 'db-vm', ownerUserId: 'grace', displayName: null, icon: null }
  ]
  signIn('root', true)
})
afterEach(() => vi.unstubAllGlobals())

describe('adopting a machine', () => {
  it('sets the owner, name and icon, and the machine then shows in the new owner Machines', async () => {
    vi.stubGlobal('fetch', fakeOrchestrator(records))
    expect(await machinesFor('ada')).toEqual([])

    signIn('root', true)
    const result = await adoptVirtualMachineAction({
      hostId,
      uuid,
      ownerUserId: 'ada',
      displayName: 'Build box',
      icon: 'ubuntu'
    })
    expect(result).toMatchObject({
      ok: true,
      data: { details: 'saved', annotation: { ownerUserId: 'ada', displayName: 'Build box', icon: 'ubuntu' } }
    })
    expect(await machinesFor('ada')).toMatchObject([{ uuid, displayName: 'Build box' }])
    expect(await machinesFor('grace')).toHaveLength(1)
  })

  it('reports a partial failure when the name and icon cannot be saved', async () => {
    vi.stubGlobal('fetch', fakeOrchestrator(records, { failMetadata: true }))
    const result = await adoptVirtualMachineAction({
      hostId,
      uuid,
      ownerUserId: 'ada',
      displayName: 'Build box',
      icon: 'ubuntu'
    })
    expect(result).toMatchObject({
      ok: true,
      data: {
        details: 'failed',
        annotation: { ownerUserId: 'ada', displayName: null, icon: null },
        detailsError: { code: 'upstream_unavailable' }
      }
    })
    expect(await machinesFor('ada')).toMatchObject([{ uuid, displayName: null }])
  })

  it('fails outright, without a second call, when the owner cannot be set', async () => {
    const orchestrator = fakeOrchestrator(records)
    vi.stubGlobal('fetch', orchestrator)
    const result = await adoptVirtualMachineAction({
      hostId,
      uuid: '9d2f1b7e-0c3a-4d58-8e61-aa00bb11cc22',
      ownerUserId: 'ada',
      displayName: null,
      icon: null
    })
    expect(result).toMatchObject({ ok: false, error: { code: 'not_found' } })
    expect(orchestrator).toHaveBeenCalledTimes(1)
  })

  it('refuses an owner that cannot view machines', async () => {
    const orchestrator = fakeOrchestrator(records)
    vi.stubGlobal('fetch', orchestrator)
    const result = await adoptVirtualMachineAction({
      hostId,
      uuid,
      ownerUserId: 'nobody',
      displayName: null,
      icon: null
    })
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'validation', messageKey: 'errors.accounts.vmOwnerNotEligible' }
    })
    expect(orchestrator).not.toHaveBeenCalled()
  })

  it('is for administrators only', async () => {
    const orchestrator = fakeOrchestrator(records)
    vi.stubGlobal('fetch', orchestrator)
    signIn('ada', false)
    for (const result of [
      await adoptVirtualMachineAction({ hostId, uuid, ownerUserId: 'ada', displayName: null, icon: null }),
      await assignVirtualMachineOwnerAction({ hostId, uuid, ownerUserId: 'ada' }),
      await releaseVirtualMachineAction({ hostId, uuid: otherUuid })
    ])
      expect(result).toMatchObject({ ok: false, error: { code: 'forbidden' } })
    expect(orchestrator).not.toHaveBeenCalled()
  })

  it('validates the name and icon before any call', async () => {
    const orchestrator = fakeOrchestrator(records)
    vi.stubGlobal('fetch', orchestrator)
    const tooLong = await adoptVirtualMachineAction({
      hostId,
      uuid,
      ownerUserId: 'ada',
      displayName: 'x'.repeat(65),
      icon: null
    })
    const badIcon = await adoptVirtualMachineAction({
      hostId,
      uuid,
      ownerUserId: 'ada',
      displayName: null,
      icon: 'beos' as never
    })
    const { displayName: _, ...withoutName } = { ownerUserId: 'ada', displayName: null, icon: null }
    const noName = await adoptVirtualMachineAction({ hostId, uuid, ...withoutName } as never)
    expect(noName).toMatchObject({ ok: false, error: { code: 'validation' } })
    expect(tooLong).toMatchObject({ ok: false, error: { code: 'validation' } })
    expect(badIcon).toMatchObject({ ok: false, error: { code: 'validation' } })
    expect(orchestrator).not.toHaveBeenCalled()
  })
})

describe('transferring and releasing a machine', () => {
  it('moves a machine from one owner Machines to another', async () => {
    vi.stubGlobal('fetch', fakeOrchestrator(records))
    expect(await assignVirtualMachineOwnerAction({ hostId, uuid: otherUuid, ownerUserId: 'ada' })).toMatchObject({
      ok: true,
      data: { ownerUserId: 'ada' }
    })
    expect(await machinesFor('grace')).toEqual([])
    expect(await machinesFor('ada')).toMatchObject([{ uuid: otherUuid }])
  })

  it('clears the owner on release and keeps the name', async () => {
    records[1].displayName = 'Database'
    vi.stubGlobal('fetch', fakeOrchestrator(records))
    signIn('root', true)
    expect(await releaseVirtualMachineAction({ hostId, uuid: otherUuid })).toMatchObject({
      ok: true,
      data: { ownerUserId: null, displayName: 'Database' }
    })
    expect(await machinesFor('grace')).toEqual([])
    expect(await machinesFor('root', true)).toHaveLength(2)
  })
})
