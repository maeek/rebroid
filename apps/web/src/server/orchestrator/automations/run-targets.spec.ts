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
  vi.mocked(orchestratorPlatformClient.listWorkflowContainers).mockResolvedValue({
    containers: [
      { id: 'c2', name: 'web', image: 'nginx:1', composeProject: 'shop', hostId: 'local', hostName: null },
      { id: 'c1', name: 'db', image: 'postgres:18', composeProject: null, hostId: 'local', hostName: null }
    ],
    failure: null
  })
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

it('adds machines without an owner for administrators, never those of somebody else', async () => {
  signIn(true)
  expect(await names()).toEqual([
    ['Shop phone', false],
    ['mine', false],
    ['nobody', true]
  ])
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
})

describe('containers', () => {
  beforeEach(() => {
    offFeatures.delete('feature.docker')
    offFeatures.add('feature.virtual-machines')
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

  it.each(['containerEngineAway', 'containersUnidentified'] as const)(
    'say that they are missing because of %s',
    async reason => {
      signIn(true)
      vi.mocked(orchestratorPlatformClient.listWorkflowContainers).mockResolvedValue({
        containers: [],
        failure: runFailures[reason]
      })
      expect((await readWorkflowRunTargets()).missing).toEqual({ docker: reason })
    }
  )
})
