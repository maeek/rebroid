import { runFailures } from '@rebroid/core/automation/run-failures'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { shortcutUser } from '@/server/shortcuts/access'
import { shortcutOptionsFor } from '@/server/shortcuts/queries'
import { containerWorkspacesClient } from '../container-workspaces/client'
import { orchestratorPlatformClient } from '../platform/client'
import { OrchestratorRequestError } from '../request'
import { orchestratorVirtualMachinesClient } from '../virtual-machines/client'
import { readWorkflowRunTargets } from './run-targets'

vi.mock('@/server/shortcuts/access', () => ({ shortcutUser: vi.fn() }))
vi.mock('@/server/shortcuts/queries', () => ({ shortcutOptionsFor: vi.fn() }))
vi.mock('../container-workspaces/client', () => ({ containerWorkspacesClient: { list: vi.fn() } }))
vi.mock('../virtual-machines/client', () => ({ orchestratorVirtualMachinesClient: { listMachines: vi.fn() } }))
vi.mock('../platform/client', () => ({ orchestratorPlatformClient: { listWorkflowContainers: vi.fn() } }))
vi.mock('../features', () => ({
  readWhileOn: (key: string, read: () => unknown, off: unknown) => (offFeatures.has(key) ? off : read())
}))

const offFeatures = new Set<string>()
const device = { kind: 'managed' as const, id: 'phone', name: 'Shop phone' }

const signIn = (isPlatformAdmin: boolean) =>
  vi.mocked(shortcutUser, { partial: true }).mockResolvedValue({
    ownerUserId: 'owner',
    isPlatformAdmin,
    permissions: { 'virtual-machines:view': true, 'container-workspaces:view': true }
  })

const names = async () => (await readWorkflowRunTargets()).targets.map(({ name, unowned }) => [name, unowned ?? false])

beforeEach(() => {
  vi.clearAllMocks()
  offFeatures.clear()
  offFeatures.add('feature.docker')
  vi.mocked(orchestratorPlatformClient.listWorkflowContainers).mockResolvedValue([
    { id: 'c2', name: 'web', image: 'nginx:1', composeProject: 'shop' },
    { id: 'c1', name: 'db', image: 'postgres:18', composeProject: null }
  ])
  vi.mocked(shortcutOptionsFor).mockResolvedValue({ workflows: [], targets: [device] })
  vi.mocked(containerWorkspacesClient.list).mockResolvedValue({ workspaces: [] })
  const machine = { hostId: 'lab', displayName: null, icon: null, osIcon: null }
  vi.mocked(orchestratorVirtualMachinesClient.listMachines, { partial: true, deep: true }).mockResolvedValue({
    hosts: [{ hostId: 'lab', name: 'Lab host' }],
    machines: [
      { ...machine, uuid: 'free', name: 'nobody', ownerUserId: null },
      { ...machine, uuid: 'mine', name: 'mine', ownerUserId: 'owner' },
      { ...machine, uuid: 'theirs', name: 'theirs', ownerUserId: 'other' }
    ]
  })
})

it("offers the account's own virtual machines after its devices", async () => {
  signIn(false)
  expect(await names()).toEqual([
    ['Shop phone', false],
    ['mine', false]
  ])
  expect(orchestratorVirtualMachinesClient.listMachines).toHaveBeenCalledWith({ userId: 'owner', scope: 'owner' })
  expect((await readWorkflowRunTargets()).targets[1]).toMatchObject({
    hostId: 'lab',
    id: 'mine',
    description: 'Lab host'
  })
})

it('adds machines without an owner for administrators, never those of somebody else', async () => {
  signIn(true)
  expect(await names()).toEqual([
    ['Shop phone', false],
    ['mine', false],
    ['nobody', true]
  ])
})

it('offers devices alone while virtual machines are off', async () => {
  signIn(true)
  offFeatures.add('feature.virtual-machines')
  expect(await names()).toEqual([['Shop phone', false]])
})

it('offers devices and says so when the virtual machines cannot be read', async () => {
  signIn(true)
  vi.mocked(orchestratorVirtualMachinesClient.listMachines).mockRejectedValue(new Error('vm read failed'))
  expect(await readWorkflowRunTargets()).toEqual({
    workflows: [],
    targets: [device],
    missing: { 'virtual-machine': 'failed', docker: 'dockerOff' }
  })
})

describe('container workspaces', () => {
  const workspace = (id: string, fields: object = {}) => ({
    id,
    name: 'Firefox',
    color: null,
    ownerUserId: 'owner',
    state: 'stopped',
    template: { id: 't', name: 'Browser' },
    image: { id: 'firefox', name: 'Firefox image' },
    ...fields
  })

  beforeEach(() => {
    offFeatures.add('feature.virtual-machines')
    vi.mocked(containerWorkspacesClient.list).mockResolvedValue({
      workspaces: [
        workspace('w-first-00000001'),
        workspace('w-other-00000002', { template: null }),
        workspace('w-theirs', { name: 'Theirs', ownerUserId: 'other' }),
        workspace('w-leaving', { name: 'Leaving', state: 'removing' })
      ]
    } as never)
  })

  it('offers those of the account, also to an administrator, and tells two of one name apart', async () => {
    signIn(true)
    expect((await readWorkflowRunTargets()).targets).toEqual([
      device,
      {
        kind: 'container-workspace',
        id: 'w-first-00000001',
        name: 'Firefox (00000001)',
        imageId: 'firefox',
        color: null,
        description: 'Browser'
      },
      {
        kind: 'container-workspace',
        id: 'w-other-00000002',
        name: 'Firefox (00000002)',
        imageId: 'firefox',
        color: null,
        description: 'Firefox image'
      }
    ])
    expect(containerWorkspacesClient.list).toHaveBeenCalledWith({ userId: 'owner', scope: 'all' })
  })

  it('says so when they cannot be read, and offers none while they are off', async () => {
    signIn(false)
    vi.mocked(containerWorkspacesClient.list).mockRejectedValue(new Error('read failed'))
    expect((await readWorkflowRunTargets()).missing).toMatchObject({ 'container-workspace': 'failed' })
    offFeatures.add('feature.container-workspaces')
    const targets = await readWorkflowRunTargets()
    expect(targets.targets).toEqual([device])
    expect(targets.missing).not.toHaveProperty('container-workspace')
  })
})

describe('containers', () => {
  beforeEach(() => {
    offFeatures.delete('feature.docker')
    offFeatures.add('feature.virtual-machines')
  })

  it('come after the other machines by name, also stopped ones, and wait for a slow engine', async () => {
    signIn(true)
    expect((await readWorkflowRunTargets()).targets).toEqual([
      device,
      { kind: 'container', id: 'db', containerId: 'c1', name: 'db', description: 'postgres:18' },
      { kind: 'container', id: 'web', containerId: 'c2', name: 'web', description: 'nginx:1 · shop' }
    ])
    expect(orchestratorPlatformClient.listWorkflowContainers).toHaveBeenCalledExactlyOnceWith(undefined)
  })

  it('hold up a form that has other machines to show for a short time only', async () => {
    signIn(true)
    await readWorkflowRunTargets({ patient: false })
    expect(orchestratorPlatformClient.listWorkflowContainers).toHaveBeenCalledExactlyOnceWith(3_000)
  })

  it('do not hold up a workflow of another type while the engine is silent', async () => {
    signIn(true)
    vi.mocked(shortcutOptionsFor, { partial: true }).mockResolvedValue({
      workflows: [
        { id: 'nightly', name: 'Nightly', machineInputs: [{ key: 'machine', type: 'virtual-machine' }] },
        { id: 'backup', name: 'Backup', machineInputs: [{ key: 'machine', type: 'docker' }] }
      ],
      targets: [device]
    })
    await expect(readWorkflowRunTargets({ workflowId: 'nightly' })).resolves.toMatchObject({
      targets: [device],
      missing: {}
    })
    await readWorkflowRunTargets({ type: 'android' })
    expect(orchestratorPlatformClient.listWorkflowContainers).not.toHaveBeenCalled()
    await readWorkflowRunTargets({ workflowId: 'backup' })
    await readWorkflowRunTargets({ workflowId: 'backup', type: 'docker' })
    expect(orchestratorPlatformClient.listWorkflowContainers).toHaveBeenCalledTimes(2)
  })

  it('are never asked for on behalf of somebody who is not an administrator', async () => {
    signIn(false)
    expect(await readWorkflowRunTargets()).toEqual({
      workflows: [],
      targets: [device],
      missing: { docker: 'notAllowed' }
    })
    expect(orchestratorPlatformClient.listWorkflowContainers).not.toHaveBeenCalled()
  })

  it('are not asked for while Docker is off', async () => {
    signIn(true)
    offFeatures.add('feature.docker')
    expect(await readWorkflowRunTargets()).toEqual({
      workflows: [],
      targets: [device],
      missing: { docker: 'dockerOff' }
    })
    expect(orchestratorPlatformClient.listWorkflowContainers).not.toHaveBeenCalled()
  })

  it('leave the other machines when the engine does not answer', async () => {
    signIn(true)
    offFeatures.delete('feature.virtual-machines')
    vi.mocked(orchestratorPlatformClient.listWorkflowContainers).mockRejectedValue(new Error('no answer'))
    expect(await names()).toEqual([
      ['Shop phone', false],
      ['mine', false],
      ['nobody', true]
    ])
    expect((await readWorkflowRunTargets()).missing).toEqual({ docker: 'failed' })
  })

  it.each(['containerEngineAway', 'containersUnidentified'] as const)(
    'say that they are missing because of %s',
    async reason => {
      signIn(true)
      vi.mocked(orchestratorPlatformClient.listWorkflowContainers).mockRejectedValue(
        new OrchestratorRequestError(runFailures[reason], 409)
      )
      expect((await readWorkflowRunTargets()).missing).toEqual({ docker: reason })
    }
  )
})
