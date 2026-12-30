import { beforeEach, describe, expect, it, vi } from 'vitest'
import { accountContext } from '@/test/orchestrator-fixtures'
import { orchestratorAppCatalogClient as apps } from '../applications/catalog-client'
import { externalDeviceClient as devices } from '../external-devices/client'
import { OrchestratorRequestError } from '../request'
import { orchestratorAutomationsClient as workflows } from './client'
import { admitDeviceAgent, admitStart, admitSteps } from './start-admission'
import type { PermissionId } from '@/shared/permissions/permissions'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets'

vi.mock('@/server/persistence/access-rules-repository', () => ({
  readAccessRules: () => ({ dockerContainers: false })
}))
vi.mock('../applications/catalog-client', () => ({ orchestratorAppCatalogClient: { getViewerRuntime: vi.fn() } }))
vi.mock('../external-devices/client', () => ({ externalDeviceClient: { get: vi.fn() } }))
vi.mock('./client', () => ({ orchestratorAutomationsClient: { get: vi.fn(), listCommands: vi.fn() } }))

type Start = Parameters<typeof admitStart>[1]
type User = Parameters<typeof admitStart>[0]

const user = accountContext({ ownerUserId: 'owner' }) as User
const without = (...lost: PermissionId[]): User => ({
  ...user,
  permissions: { ...user.permissions, ...Object.fromEntries(lost.map(id => [id, false])) }
})
const device = { kind: 'device', id: 'phone' } as const
const machines = {
  'virtual-machine': { kind: 'virtual-machine', hostId: 'lab', uuid: 'a0000000-0000-4000-8000-000000000001' },
  'container-workspace': { kind: 'container-workspace', id: 'w1' },
  docker: { kind: 'container', name: 'web' }
} as const satisfies Partial<Record<WorkflowMachineType, WorkflowTargetRef>>

const definitionFor = (type: WorkflowMachineType, uses?: string) =>
  ({
    spec: {
      inputs: [{ key: 'machine', type, required: true }],
      steps: uses ? [{ id: 'step', uses, with: {} }] : []
    }
  }) as never
const workflowFor = (type: WorkflowMachineType, uses?: string) =>
  vi.mocked(workflows.get, { partial: true }).mockResolvedValue({
    id: 'workflow',
    machineInputs: [{ key: 'machine', type }],
    definition: definitionFor(type, uses)
  })
const connected = (attachmentId: string | null, more: object = {}) => {
  vi.mocked(apps.getViewerRuntime).mockRejectedValue(new OrchestratorRequestError('Unknown device', 404))
  vi.mocked(devices.get, { partial: true }).mockResolvedValue({
    ownerUserId: 'owner',
    transport: 'tcp',
    connection: { state: attachmentId ? 'ready' : 'offline', attachmentId } as never,
    ...more
  })
}
const admit = (request: Partial<Start>, account = user) =>
  admitStart(account, { workflowId: 'workflow', target: device, by: 'person', ...request })

beforeEach(() => {
  vi.resetAllMocks()
  workflowFor('android')
  vi.mocked(workflows.listCommands).mockResolvedValue([])
  vi.mocked(apps.getViewerRuntime, { partial: true }).mockResolvedValue({ ownerUserId: 'owner' })
})

describe('a managed device', () => {
  it('is bound to no connection, whoever asks', async () => {
    for (const by of ['person', 'editor', 'token', 'assistant', 'plan'] as const)
      await expect(admit({ by })).resolves.toMatchObject({ offer: 'device', attachmentId: undefined })
    expect(devices.get).not.toHaveBeenCalled()
  })

  it('needs the permissions for a start and for a profile, before anything is read', async () => {
    for (const by of ['person', 'token', 'plan'] as const) {
      await expect(
        admit({ by, device: { startPolicy: 'start-if-needed' } }, without('applications:start'))
      ).rejects.toMatchObject({ code: 'forbidden' })
      await expect(
        admit({ by, device: { profileName: 'work' } }, without('applications:switch-profile'))
      ).rejects.toMatchObject({ code: 'forbidden' })
    }
    expect(apps.getViewerRuntime).not.toHaveBeenCalled()
  })

  it('has to belong to the account', async () => {
    vi.mocked(apps.getViewerRuntime, { partial: true }).mockResolvedValue({ ownerUserId: 'other' })
    await expect(admit({})).rejects.toMatchObject({ status: 403 })
    await expect(admit({ target: { kind: 'device', id: '' } })).rejects.toMatchObject({ status: 400 })
    expect(workflows.get).not.toHaveBeenCalled()
  })
})

describe('a connected device', () => {
  const conflict = { code: 'conflict' }

  it.each<[string, Start['by'], string | null, string | undefined, object, string | undefined | typeof conflict]>([
    ['a person on the connection that they see', 'person', 'now', 'now', {}, 'now'],
    ['a person on an earlier connection', 'person', 'now', 'earlier', {}, conflict],
    ['a person who names none', 'person', 'now', undefined, { unattendedConnect: true }, conflict],
    ['an editor, which takes the connection of now', 'editor', 'now', undefined, {}, 'now'],
    ['an editor on an earlier connection', 'editor', 'now', 'earlier', {}, conflict],
    ['an editor while the device is offline', 'editor', null, undefined, {}, conflict],
    [
      'a token, where workflows may connect the device',
      'token',
      null,
      undefined,
      { unattendedConnect: true },
      undefined
    ],
    ['a token, where they may not', 'token', null, undefined, {}, conflict],
    ['an assistant, which takes the connection of now', 'assistant', 'now', undefined, {}, 'now'],
    ['an assistant while the device is offline', 'assistant', null, undefined, {}, undefined],
    ['a plan, while the device is offline', 'plan', null, undefined, {}, undefined]
  ])('answers %s', async (_, by, now, attachmentId, more, answer) => {
    connected(now, more)
    const asked = admit({ by, device: { attachmentId } })
    if (answer === conflict) await expect(asked).rejects.toMatchObject(conflict)
    else await expect(asked).resolves.toMatchObject({ offer: 'external-device', attachmentId: answer })
  })

  it('takes no start and no profile, and needs the permission for such devices', async () => {
    connected('now')
    for (const choice of [{ startPolicy: 'start-if-needed' }, { profileName: 'work' }])
      await expect(admit({ by: 'plan', device: choice })).rejects.toMatchObject({ code: 'validation' })
    await expect(admit({ by: 'plan' }, without('devices:use-external'))).rejects.toMatchObject({ code: 'forbidden' })
    connected('now', { ownerUserId: 'other' })
    await expect(admit({ by: 'plan' })).rejects.toMatchObject({ code: 'not_found' })
  })

  it('is offered to the device agent and to single steps on the connection that the person sees', async () => {
    connected('now')
    await expect(admitDeviceAgent(user, 'phone', 'now')).resolves.toBe('external-device')
    await expect(admitDeviceAgent(user, 'phone', undefined)).rejects.toMatchObject(conflict)
    const steps = (attachmentId?: string) =>
      admitSteps(user, { target: device, attachmentId }, definitionFor('android'))
    await expect(steps('now')).resolves.toBeUndefined()
    await expect(steps('earlier')).rejects.toMatchObject(conflict)
  })
})

describe('any other machine', () => {
  const administrator = { ...user, isPlatformAdmin: true }

  it.each(Object.entries(machines))('of the type %s is not looked up as a device', async (type, target) => {
    workflowFor(type as WorkflowMachineType)
    await expect(admit({ target }, administrator)).resolves.toMatchObject({ offer: target.kind })
    expect(apps.getViewerRuntime).not.toHaveBeenCalled()
  })

  it('needs the permission to see it, for whoever asks', async () => {
    for (const [type, permission] of [
      ['virtual-machine', 'virtual-machines:view'],
      ['container-workspace', 'container-workspaces:view']
    ] as const) {
      workflowFor(type)
      for (const by of ['person', 'editor', 'token', 'plan'] as const)
        await expect(admit({ target: machines[type], by }, without(permission))).rejects.toMatchObject({
          code: 'forbidden'
        })
    }
    await expect(admit({ target: machines.docker })).rejects.toMatchObject({ code: 'forbidden' })
    expect(workflows.get).not.toHaveBeenCalled()
  })

  it('needs the scope of a token for its kind, and the rule of the administrator for containers', async () => {
    const token = { ...administrator, tokenId: 'token', scopes: ['runs:start', 'containers:use'] as const }
    await expect(admit({ target: machines['virtual-machine'], by: 'token' }, token)).rejects.toThrow(
      'virtual-machines:use'
    )
    await expect(admit({ target: machines.docker, by: 'token' }, token)).rejects.toThrow(/does not let API tokens/)
  })
})

describe('the steps', () => {
  const command = { uses: 'machine.start', needs: ['start'], requiredPermissions: [], administratorOnly: false }

  it('are checked on the machine, and those of a draft in place of the saved ones', async () => {
    vi.mocked(workflows.listCommands, { partial: true, deep: true }).mockResolvedValue([command] as never)
    workflowFor('virtual-machine', 'machine.start')
    const target = machines['virtual-machine']
    await expect(admit({ target })).resolves.toBeDefined()
    await expect(admit({ target }, without('virtual-machines:start'))).rejects.toMatchObject({ code: 'forbidden' })
    await expect(admit({ target, draft: definitionFor('virtual-machine', 'nothing.known') })).rejects.toThrow(
      'nothing.known'
    )
    await expect(admit({ target: device })).rejects.toThrow('This workflow is for virtual machines')
  })
})

describe('a stored plan', () => {
  it('stays editable when its device is gone or its workflow is for another type', async () => {
    vi.mocked(apps.getViewerRuntime).mockRejectedValue(new OrchestratorRequestError('Unknown device', 404))
    vi.mocked(devices.get).mockRejectedValue(new OrchestratorRequestError('Unknown device', 404))
    await expect(admit({ by: 'plan' })).rejects.toThrow()
    await expect(admit({ by: 'plan', stored: true })).resolves.toMatchObject({ offer: 'device' })
    workflowFor('virtual-machine', 'nothing.known')
    await expect(admit({ by: 'plan', stored: true })).resolves.toBeDefined()
    const target = machines['virtual-machine']
    await expect(admit({ target, by: 'plan', stored: true })).rejects.toThrow('nothing.known')
  })

  it('is not saved while the orchestrator does not answer', async () => {
    vi.mocked(apps.getViewerRuntime).mockRejectedValue(new OrchestratorRequestError('Unavailable', 503))
    await expect(admit({ by: 'plan', stored: true })).rejects.toMatchObject({ status: 503 })
  })
})
