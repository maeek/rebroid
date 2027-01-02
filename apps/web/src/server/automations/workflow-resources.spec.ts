import { managedKinds } from '@rebroid/core/automation/management/action'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fullPermissions, unlimitedQuota } from '@/shared/permissions/permissions'
import { readWorkflowResources } from './workflow-resources'
import type { OperationActor } from '@/server/auth/operation-actor'

const mocks = vi.hoisted(() => ({ runNamedAction: vi.fn(), listRunnableOptions: vi.fn(), isFeatureEffective: vi.fn() }))

vi.mock('@/server/public-api/run-operation', () => ({ runNamedAction: mocks.runNamedAction }))
vi.mock('@/server/orchestrator/automations/client', () => ({
  orchestratorAutomationsClient: { listRunnableOptions: mocks.listRunnableOptions }
}))
vi.mock('@/server/orchestrator/features', () => ({ loadFeatureFlags: () => Promise.resolve({}) }))
vi.mock('@/shared/model/features/feature-availability', async original => ({
  ...(await original<object>()),
  isFeatureEffective: mocks.isFeatureEffective
}))

const administrator: OperationActor = {
  ownerUserId: 'admin',
  groupIds: [],
  isPlatformAdmin: true,
  permissions: fullPermissions,
  quotas: unlimitedQuota
}
const person: OperationActor = {
  ownerUserId: 'ada',
  groupIds: [],
  isPlatformAdmin: false,
  permissions: { 'automations:run': true, 'virtual-machines:view': true },
  quotas: unlimitedQuota
}

const answers = (byAction: Record<string, unknown>) =>
  mocks.runNamedAction.mockImplementation(({ name }: { name: string }, input: { params: { hostId?: string } }) => {
    const answer = byAction[name]
    if (answer instanceof Error) return Promise.reject(answer)
    return Promise.resolve(typeof answer === 'function' ? (answer as (given: unknown) => unknown)(input) : answer)
  })

const read = (query: Parameters<typeof readWorkflowResources>[0], actor = administrator) =>
  readWorkflowResources(query, { actor, signal: new AbortController().signal })

describe('the objects that a step can name', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mocks.isFeatureEffective.mockReturnValue(true)
  })

  it('has a source for every kind', async () => {
    answers({})
    mocks.listRunnableOptions.mockResolvedValue([])

    for (const kind of managedKinds) await expect(read({ kind })).resolves.toEqual({ items: [] })
  })

  it('names a container by its host and name, in groups by host', async () => {
    answers({
      'docker.listContainers': {
        items: [
          { hostId: 'b', hostName: 'nas', id: '1', name: 'web', image: 'nginx:latest' },
          { hostId: 'local', hostName: 'lab', id: '2', name: 'db', image: 'postgres:18' }
        ],
        total: 2,
        unavailableHosts: [{ id: 'c', name: 'attic', reason: 'away' }]
      }
    })

    await expect(read({ kind: 'container' })).resolves.toEqual({
      items: [
        { ref: { id: 'db', hostId: 'local' }, name: 'db', detail: 'postgres:18', group: 'lab' },
        { ref: { id: 'web', hostId: 'b' }, name: 'web', detail: 'nginx:latest', group: 'nas' }
      ],
      incomplete: true
    })
  })

  it('does not take the machine of a schedule for the schedule', async () => {
    answers({
      'schedule.list': { items: [{ id: 's1', name: 'Nightly', target: { kind: 'device', id: 'd1' } }], total: 1 }
    })

    await expect(read({ kind: 'schedule' })).resolves.toEqual({ items: [{ ref: { id: 's1' }, name: 'Nightly' }] })
  })

  it('offers only hosts with virtual machines to their steps, and those with an engine to the steps of Docker', async () => {
    answers({
      'host.list': [
        { id: 'h1', name: 'lab', virtualMachines: true, enabled: true },
        { id: 'h2', name: 'nas', virtualMachines: false, enabled: true }
      ],
      'docker.listHosts': [{ id: 'local', name: 'lab' }]
    })

    await expect(read({ kind: 'host', uses: 'rebroid.vm.create' })).resolves.toEqual({
      items: [{ ref: { id: 'h1' }, name: 'lab' }]
    })
    await expect(read({ kind: 'host', uses: 'rebroid.docker.pullImage' })).resolves.toEqual({
      items: [{ ref: { id: 'local' }, name: 'lab' }]
    })
  })

  it('keeps the disks of the other hosts when one does not answer', async () => {
    answers({
      'host.list': [
        { id: 'h1', name: 'lab' },
        { id: 'h2', name: 'attic' }
      ],
      'storagePool.list': ({ params }: { params: { hostId: string } }) => {
        if (params.hostId === 'h2') throw new Error('away')
        return { pools: [{ hostId: 'h1', uuid: 'p1', name: 'default' }] }
      },
      'storageVolume.list': { items: [{ name: 'disk.qcow2', capacityBytes: 21_474_836_480 }], total: 1 }
    })

    await expect(read({ kind: 'storage-volume' })).resolves.toEqual({
      items: [
        { ref: { id: 'p1/disk.qcow2', hostId: 'h1' }, name: 'disk.qcow2', detail: '20 GiB', group: 'lab, default' }
      ],
      incomplete: true
    })
  })

  it('asks one machine of each host for the guest tools until the step names its machine', async () => {
    answers({
      'vm.list': {
        items: ['u1', 'u2'].map(uuid => ({
          name: uuid,
          hostName: 'lab',
          target: { kind: 'virtual-machine', hostId: 'h1', uuid }
        })),
        total: 2
      },
      'vm.listGuestTools': { tools: [{ id: 't1', name: 'virtio.iso' }] }
    })

    await expect(read({ kind: 'guest-tools' }, person)).resolves.toEqual({
      items: [{ ref: { id: 't1', hostId: 'h1' }, name: 'virtio.iso', group: 'lab' }]
    })
  })

  it('uses the list that the account can read, and says why it can read none', async () => {
    answers({ 'notification.listDestinations': [{ id: 'n1', name: 'Phone', type: 'ntfy' }] })

    await expect(read({ kind: 'alert-destination' }, person)).resolves.toMatchObject({ items: [{ name: 'Phone' }] })
    await expect(read({ kind: 'backup' }, person)).resolves.toEqual({ items: [], unavailable: 'administrator' })
    await expect(read({ kind: 'remote-desktop' }, person)).resolves.toEqual({ items: [], unavailable: 'permission' })

    mocks.isFeatureEffective.mockReturnValue(false)
    await expect(read({ kind: 'container' })).resolves.toEqual({ items: [], unavailable: 'feature' })
  })

  it('asks for the machines of everybody only for an administrator', async () => {
    answers({ 'vm.list': { items: [], total: 0 } })

    await read({ kind: 'virtual-machine' })
    await read({ kind: 'virtual-machine' }, person)

    const queries = mocks.runNamedAction.mock.calls.map(([, input]: unknown[]) => (input as { query: object }).query)
    expect(queries).toEqual([expect.objectContaining({ owner: 'all' }), expect.not.objectContaining({ owner: 'all' })])
  })
})
