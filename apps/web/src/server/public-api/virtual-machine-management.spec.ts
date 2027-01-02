import { beforeEach, describe, expect, it, vi } from 'vitest'
import { issueApiToken } from '@/server/auth/api-tokens'
import { userService } from '@/server/auth/user'
import { apiTokenScopes } from '@/shared/contracts/api-token'
import { machine, target, usePublicMachineApi } from '@/test/public-machine-api'
import { createTestSessionIdentity } from '@/test/test-administrator'
import { assistantActionsOf } from './assistant-rule'
import { virtualMachineOperations } from './virtual-machines'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/server', async importOriginal => ({
  ...(await importOriginal<typeof import('next/server')>()),
  connection: vi.fn()
}))

const host = {
  hostId: 'lab',
  name: 'Lab',
  kind: 'local',
  state: 'connected',
  available: true,
  stale: false,
  refreshedAt: null
}
const path = `/virtual-machines/${target.hostId}/${target.uuid}`
const upstream = `/virtual-machines/hosts/${target.hostId}/machines/${target.uuid}`
const templateId = 'b0000000-0000-4000-8000-000000000002'
const revision = 'a'.repeat(64)
const recipe = {
  osPreset: 'debian',
  vcpus: 2,
  memoryMib: 2048,
  firmware: 'uefi',
  tpm: false,
  cpuMode: 'host-passthrough',
  diskBus: 'virtio',
  nicModel: 'virtio',
  video: 'virtio',
  sound: false,
  guestAgent: true,
  clock: 'utc',
  hyperv: false,
  disk: null,
  cdrom: null,
  network: null,
  autostart: false
}

describe('managing virtual machines through the public API', () => {
  const api = usePublicMachineApi()
  const { send, tokenFor } = api

  beforeEach(() => {
    const changed = { host, machine }
    for (const action of ['start', 'force-off']) api.answers[`POST ${upstream}/actions/${action}`] = changed
    api.answers['POST /virtual-machines/hosts/lab/machines'] = { ...changed, incomplete: [] }
    api.answers[`POST /virtual-machines/templates/${templateId}/machines`] = { ...changed, incomplete: [] }
    api.answers[`POST ${upstream}/delete`] = { host, deleted: [], failed: [] }
    api.answers[`PUT ${upstream}/owner`] = { ...machine, ownerUserId: null }
  })

  /** A token of somebody who can create, start, change and delete their own machines. */
  const ownerToken = async () => {
    const administrator = { identity: api.identity, requestId: 'test' }
    const group = await userService.createGroup(
      {
        name: 'Operators',
        permissions: {
          'api-tokens:manage': true,
          'virtual-machines:view': true,
          'virtual-machines:start': true,
          'virtual-machines:create': true,
          'virtual-machines:edit-details': true,
          'virtual-machines:delete': true
        }
      },
      administrator
    )
    const { id } = await userService.createUser(
      { username: 'operator', password: 'temporary-password', groupIds: [group.id] },
      administrator
    )
    const user = await userService.completeRequiredPasswordChange(id, 'temporary-password', 'replacement-password')
    const scopes = apiTokenScopes.filter(scope => scope.startsWith('virtual-machines:'))
    return issueApiToken(createTestSessionIdentity(user), { name: 'token', scopes, expiryDays: 7 }).credential
  }

  it('asks for the scope of what is done', async () => {
    const reader = tokenFor(['virtual-machines:read'])
    const older = tokenFor(['virtual-machines:use'])
    const user = tokenFor(['virtual-machines:use', 'virtual-machines:write'])
    expect((await send(reader, 'POST', `${path}/power`, { action: 'start' })).status).toBe(403)
    expect((await send(older, 'POST', `${path}/power`, { action: 'start' })).status).toBe(403)
    expect((await send(reader, 'GET', '/virtual-machines?owner=all')).status).toBe(403)
    expect((await send(older, 'DELETE', path, { disks: 'own' })).status).toBe(403)
    expect(api.changes).toEqual([])
    expect(await send(user, 'POST', `${path}/power`, { action: 'force-off' })).toMatchObject({
      status: 200,
      body: { target, name: 'debian', hostName: 'Lab' }
    })
    expect(api.changes).toEqual([{ path: `POST ${upstream}/actions/force-off`, body: undefined }])
  })

  it('leaves what is for administrators to them, and limits others to their own machines', async () => {
    const credential = await ownerToken()
    const create = { hostId: 'lab', name: 'web', recipe, start: false }
    expect((await send(credential, 'POST', '/virtual-machines', create)).status).toBe(403)
    expect((await send(credential, 'POST', `${path}/owner`, { ownerUserId: null })).status).toBe(403)
    expect((await send(credential, 'GET', `${path}/activity`)).status).toBe(403)
    expect((await send(credential, 'GET', '/virtual-machines?owner=all')).status).toBe(403)
    // Pausing takes the permission to stop machines, which this account does not have.
    expect((await send(credential, 'POST', `${path}/power`, { action: 'pause' })).status).toBe(403)
    expect(api.changes).toEqual([])

    const scopes: (string | null)[] = []
    const answer = globalThis.fetch
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') scopes.push(new Headers(init.headers).get('x-rebroid-vm-scope'))
      return answer(url, init)
    })
    expect((await send(credential, 'POST', `${path}/power`, { action: 'start' })).status).toBe(200)
    expect(
      (await send(credential, 'POST', `/virtual-machine-templates/${templateId}/machines`, { start: false })).status
    ).toBe(201)
    expect(scopes).toEqual(['owner', 'owner'])
  })

  it('creates a machine for the account unless another owner or none is named', async () => {
    const credential = tokenFor(['virtual-machines:write'])
    const create = { hostId: 'lab', name: 'web', recipe, start: false }
    expect((await send(credential, 'POST', '/virtual-machines', create)).status).toBe(201)
    await send(credential, 'POST', '/virtual-machines', { ...create, ownerUserId: null })
    expect(api.changes.map(({ body }) => (body as { ownerUserId: unknown }).ownerUserId)).toEqual(['admin', null])
    expect((await send(credential, 'POST', '/virtual-machines', { ...create, hostPath: '/' })).status).toBe(400)
  })

  it('deletes no disk that is not asked for', async () => {
    const credential = tokenFor(['virtual-machines:write'])
    expect((await send(credential, 'DELETE', path)).status).toBe(400)
    expect(await send(credential, 'DELETE', path, { disks: 'own' })).toMatchObject({
      status: 200,
      body: { deleted: [], failed: [] }
    })
    expect(api.changes).toEqual([{ path: `POST ${upstream}/delete`, body: { volumes: 'own', forceOff: false } }])
  })

  it('says which parts of a hardware change were refused', async () => {
    api.answers[`PATCH ${upstream}/definition`] = Response.json(
      {
        code: 'definition_invalid',
        message: 'The change was refused.',
        errors: [{ deviceId: 'disk:vda', field: 'bus', code: 'rejected' }]
      },
      { status: 422 }
    )
    const answer = await send(tokenFor(['virtual-machines:write']), 'PATCH', `${path}/hardware`, {
      expectedRevision: revision,
      devices: [{ op: 'update', id: 'disk:vda', fields: { bus: 'sata' } }]
    })
    expect(answer).toMatchObject({
      status: 422,
      body: { error: { message: 'Some of the hardware changes were refused.\ndisk:vda/bus: rejected' } }
    })
  })

  it('tells older tokens only which machines there are and what they use', () => {
    const open = virtualMachineOperations.filter(({ scope, besides }) => scope === 'virtual-machines:read' && !besides)
    expect(open.map(({ path: full }) => full.split('/').at(-1)).toSorted()).toEqual([
      'health',
      'metrics',
      'stats',
      'virtual-machines'
    ])
  })

  it('keeps what loses data apart from what does not', () => {
    const actions = virtualMachineOperations.flatMap(op => assistantActionsOf(op))
    expect(actions.flatMap(({ name, losesData }) => (losesData ? [name] : [])).toSorted()).toEqual([
      'vm.delete',
      'vm.deleteCheckpoint',
      'vm.deleteSnapshot',
      'vm.deleteTemplate',
      'vm.discardPendingHardware',
      'vm.forceOff',
      'vm.reset',
      'vm.resizeDisk',
      'vm.revertSnapshot',
      'vm.startDiskJob',
      'vm.updateHardware',
      'vm.updateTuning'
    ])
    expect(new Set(actions.map(({ name }) => name)).size).toBe(actions.length)
  })
})
