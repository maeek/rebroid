import { runFailures } from '@rebroid/core/automation/run-failures'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { accountContext } from '@/test/orchestrator-fixtures'
import { orchestratorAppCatalogClient as apps } from '../applications/catalog-client'
import { containerWorkspacesClient as workspaces } from '../container-workspaces/client'
import { externalDeviceClient as devices } from '../external-devices/client'
import { requireFeature } from '../features'
import { orchestratorPlatformClient as platform } from '../platform/client'
import { OrchestratorRequestError } from '../request'
import { orchestratorVirtualMachinesClient as virtualMachines } from '../virtual-machines/client'
import { orchestratorAutomationsClient as workflows } from './client'
import { executeShortcut, validateShortcutExecution } from './shortcut-execution'
import type { WorkflowShortcutInput } from '@/shared/contracts/workflow-shortcut'

vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('../features', () => ({ requireFeature: vi.fn(), readWhileOn: vi.fn((_, read: () => unknown) => read()) }))
vi.mock('../platform/client', () => ({ orchestratorPlatformClient: { listWorkflowContainers: vi.fn() } }))
vi.mock('../container-workspaces/client', () => ({ containerWorkspacesClient: { list: vi.fn() } }))
vi.mock('../virtual-machines/client', () => ({ orchestratorVirtualMachinesClient: { listMachines: vi.fn() } }))
vi.mock('../applications/catalog-client', () => ({
  orchestratorAppCatalogClient: { listApplicationSummaries: vi.fn(), getViewerRuntime: vi.fn() }
}))
vi.mock('../external-devices/client', () => ({ externalDeviceClient: { get: vi.fn() } }))
vi.mock('./client', () => ({ orchestratorAutomationsClient: { get: vi.fn(), listCommands: vi.fn(), run: vi.fn() } }))

const user = accountContext({
  ownerUserId: 'owner',
  permissions: { 'automations:run': true, 'devices:use-external': true, 'applications:start': true }
}) as Parameters<typeof executeShortcut>[0]
const managed: WorkflowShortcutInput = {
  name: 'Shop card',
  automationId: 'workflow',
  presentation: 'stay-here',
  target: { kind: 'managed', targetDeviceId: 'target', startPolicy: 'start-if-needed', profile: { binding: 'current' } }
}
const external: WorkflowShortcutInput = {
  ...managed,
  presentation: 'open-viewer-on-success',
  target: { kind: 'external', targetDeviceId: 'target' }
}
const invocation = { shortcutId: 'shortcut', shortcutRevision: 2, invocationKey: 'invocation' }
const inputWorkflow = {
  id: 'workflow',
  name: 'Show card',
  machineInputs: [{ key: 'machine', type: 'android' }],
  inputRevision: 2,
  configuredSecrets: ['savedKey'],
  definition: {
    spec: {
      steps: [],
      inputs: [
        { key: 'machine', type: 'android', required: true },
        { key: 'city', type: 'text', required: true, default: 'Paris' },
        { key: 'savedKey', type: 'secret', required: true },
        { key: 'token', type: 'secret', required: true }
      ]
    }
  }
}
const target = { id: 'target', name: 'Selgros', ownerUserId: 'owner', currentStatus: 'stopped' }
const device = {
  name: 'Phone',
  ownerUserId: 'owner',
  transport: 'tcp',
  connection: { state: 'offline', attachmentId: null }
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(workflows.get).mockResolvedValue({
    id: 'workflow',
    name: 'Show card',
    machineInputs: [{ key: 'machine', type: 'android' }],
    definition: { spec: { inputs: [{ key: 'machine', type: 'android', required: true }], steps: [] } }
  } as never)
  vi.mocked(workflows.listCommands).mockResolvedValue([])
  vi.mocked(apps.listApplicationSummaries).mockResolvedValue([target] as never)
  vi.mocked(apps.getViewerRuntime, { partial: true }).mockResolvedValue({ ownerUserId: 'owner' })
  vi.mocked(devices.get).mockResolvedValue(device as never)
  vi.mocked(workflows.run).mockResolvedValue({ id: 'run', targetDeviceId: 'target' } as never)
})

const notManaged = () =>
  vi.mocked(apps.getViewerRuntime).mockRejectedValue(new OrchestratorRequestError('Unknown managed device', 404))

it('saves an offline device but binds a run and viewer to its verified attachment', async () => {
  notManaged()
  await expect(validateShortcutExecution(user, external)).resolves.toEqual({
    targetName: 'Phone',
    workflowName: 'Show card'
  })
  await expect(executeShortcut(user, external, invocation)).rejects.toMatchObject({ code: 'conflict' })
  expect(workflows.run).not.toHaveBeenCalled()
  vi.mocked(devices.get).mockResolvedValue({
    ...device,
    connection: { state: 'ready', attachmentId: 'attachment' }
  } as never)
  vi.mocked(workflows.run).mockResolvedValue({
    id: 'run',
    targetDeviceId: 'target',
    targetAttachmentId: 'attachment'
  } as never)
  await expect(executeShortcut(user, external, invocation)).resolves.toEqual({
    runId: 'run',
    viewerHref: '/machines/external/target?attachment=attachment'
  })
  expect(workflows.run).toHaveBeenCalledWith('owner', 'workflow', {
    targetDeviceId: 'target',
    attachmentId: 'attachment',
    shortcutInvocation: invocation
  })
})

it('sends the current profile through managed startup and returns a silent result', async () => {
  await expect(executeShortcut(user, managed, invocation)).resolves.toEqual({ runId: 'run', viewerHref: null })
  expect(workflows.run).toHaveBeenCalledWith('owner', 'workflow', {
    targetDeviceId: 'target',
    startPolicy: 'start-if-needed',
    useCurrentProfile: true,
    shortcutInvocation: invocation
  })
})

it('runs a shortcut of a workflow whose only input is its machine without a review', async () => {
  const machine = { key: 'machine', type: 'android', required: true }
  const workflow = (inputs: object[]) => ({
    ...inputWorkflow,
    definition: { spec: { steps: [], inputs } }
  })
  vi.mocked(workflows.get).mockResolvedValue(workflow([machine]) as never)
  await expect(executeShortcut(user, managed, invocation)).resolves.toMatchObject({ runId: 'run' })
  expect(vi.mocked(workflows.run).mock.calls[0][2]).not.toHaveProperty('inputs')

  vi.mocked(workflows.get).mockResolvedValue(
    workflow([machine, { key: 'pin', type: 'secret', required: true }]) as never
  )
  await expect(executeShortcut(user, managed, invocation)).resolves.toMatchObject({
    review: { workflow: { inputs: [{ key: 'pin' }] } }
  })
  await expect(
    validateShortcutExecution(user, {
      ...managed,
      inputSettings: { revision: 2, textValues: { machine: 'target' }, askBeforeRun: false }
    })
  ).rejects.toMatchObject({
    code: 'validation',
    message: expect.stringContaining('"machine" is the machine of the run.')
  })
})

it('opens a managed viewer through the successful run', async () => {
  await expect(
    executeShortcut(user, { ...managed, presentation: 'open-viewer-on-success' }, invocation)
  ).resolves.toEqual({ runId: 'run', viewerHref: '/viewer/devices/target?run=run' })
})

it('does not save a shortcut for a workflow for virtual machines', async () => {
  vi.mocked(workflows.get).mockResolvedValue({
    ...inputWorkflow,
    definition: { spec: { inputs: [{ key: 'machine', type: 'virtual-machine', required: true }], steps: [] } }
  } as never)
  for (const shortcut of [managed, external]) {
    if (shortcut === external) notManaged()
    await expect(validateShortcutExecution(user, shortcut)).rejects.toMatchObject({
      code: 'validation',
      message: 'This workflow is for virtual machines and cannot run on a device.'
    })
  }
})

it('does not run on a device that is managed by now instead of connected, or the other way around', async () => {
  await expect(executeShortcut(user, { ...external }, invocation)).rejects.toMatchObject({ code: 'not_found' })
  notManaged()
  await expect(validateShortcutExecution(user, managed)).rejects.toThrow()
  expect(workflows.run).not.toHaveBeenCalled()
})

it('rejects saved secret, undeclared and stale text fields before persistence', async () => {
  vi.mocked(workflows.get).mockResolvedValue(inputWorkflow as never)
  for (const [revision, key] of [
    [2, 'token'],
    [2, 'extra'],
    [1, 'city']
  ] as const) {
    await expect(
      validateShortcutExecution(user, {
        ...managed,
        inputSettings: { revision, textValues: { [key]: 'value' }, askBeforeRun: false }
      })
    ).rejects.toThrow()
  }
})

it('prompts legacy shortcuts for missing values and runs with reviewed values and the original managed target', async () => {
  vi.mocked(workflows.get).mockResolvedValue(inputWorkflow as never)
  await expect(executeShortcut(user, managed, invocation)).resolves.toMatchObject({
    review: { values: {}, workflow: { inputRevision: 2, configuredSecrets: ['savedKey'] } }
  })
  expect(workflows.run).not.toHaveBeenCalled()
  await executeShortcut(user, managed, invocation, { inputRevision: 2, values: { token: 'one run' } })
  expect(workflows.run).toHaveBeenCalledWith('owner', 'workflow', {
    targetDeviceId: 'target',
    startPolicy: 'start-if-needed',
    useCurrentProfile: true,
    shortcutInvocation: invocation,
    inputRevision: 2,
    inputs: { token: 'one run' }
  })
})

it('uses saved text without a prompt when defaults satisfy required inputs', async () => {
  vi.mocked(workflows.get).mockResolvedValue({ ...inputWorkflow, configuredSecrets: ['token', 'savedKey'] } as never)
  const shortcut = { ...managed, inputSettings: { revision: 2, textValues: { city: 'Denver' }, askBeforeRun: false } }
  await validateShortcutExecution(user, shortcut)
  await executeShortcut(user, shortcut, invocation)
  expect(workflows.run).toHaveBeenCalledWith(
    'owner',
    'workflow',
    expect.objectContaining({ inputRevision: 2, inputs: { city: 'Denver' } })
  )
})

it('discards one-run values and reopens review when workflow declarations or the verified attachment change', async () => {
  notManaged()
  vi.mocked(workflows.get).mockResolvedValue(inputWorkflow as never)
  vi.mocked(devices.get).mockResolvedValue({
    ...device,
    connection: { state: 'ready', attachmentId: 'current' }
  } as never)
  const shortcut = { ...external, inputSettings: { revision: 1, textValues: { city: 'old' }, askBeforeRun: true } }
  for (const [revision, attachmentId] of [
    [1, 'current'],
    [2, 'previous']
  ] as const) {
    const result = await executeShortcut(user, shortcut, invocation, {
      inputRevision: revision,
      attachmentId,
      values: { token: 'discard' }
    })
    expect(result).toMatchObject({ review: { workflow: { inputRevision: 2 }, attachmentId: 'current', values: {} } })
    expect(JSON.stringify(result)).not.toContain('discard')
  }
  expect(workflows.run).not.toHaveBeenCalled()
})

it('rejects a revoked grant and a foreign target, including for an administrator', async () => {
  await expect(
    validateShortcutExecution({ ...user, permissions: { 'automations:run': true } }, managed)
  ).rejects.toMatchObject({ code: 'forbidden' })
  vi.mocked(apps.listApplicationSummaries).mockResolvedValue([{ ...target, ownerUserId: 'other' }] as never)
  await expect(executeShortcut({ ...user, isPlatformAdmin: true }, managed, invocation)).rejects.toMatchObject({
    code: 'not_found'
  })
  expect(workflows.run).not.toHaveBeenCalled()
})

describe('on a virtual machine or a container', () => {
  const uuid = 'a0000000-0000-4000-8000-000000000001'
  const containerId = 'f'.repeat(64)
  const onMachine: WorkflowShortcutInput = {
    ...managed,
    presentation: 'open-viewer-on-success',
    target: { kind: 'virtual-machine', hostId: 'lab', uuid }
  }
  const onContainer: WorkflowShortcutInput = { ...managed, target: { kind: 'container', name: 'web' } }
  const permissions = { 'automations:run': true, 'virtual-machines:view': true }
  const viewer = { ...user, permissions }
  const administrator = { ...viewer, isPlatformAdmin: true }
  const token = { ...administrator, tokenId: 'token', scopes: ['workflows:write'] as const }

  beforeEach(() => {
    vi.mocked(workflows.get).mockResolvedValue(workflowFor('virtual-machine'))
    vi.mocked(virtualMachines.listMachines).mockResolvedValue({
      hosts: [],
      machines: [
        { hostId: 'other', uuid, name: 'twin', displayName: null, ownerUserId: 'owner' },
        { hostId: 'lab', uuid, name: 'debian', displayName: 'Build server', ownerUserId: 'owner' }
      ]
    } as never)
    vi.mocked(platform.listWorkflowContainers).mockResolvedValue([{ id: containerId, name: 'web' }] as never)
  })
  const workflowFor = (type: string) =>
    ({
      id: 'workflow',
      name: 'Nightly',
      machineInputs: [{ key: 'machine', type }],
      definition: { spec: { inputs: [{ key: 'machine', type, required: true }], steps: [] } }
    }) as never

  it('saves an own machine under its name, told apart from its UUID on another host', async () => {
    await expect(validateShortcutExecution(viewer, onMachine)).resolves.toEqual({
      targetName: 'Build server',
      workflowName: 'Nightly'
    })
    expect(virtualMachines.listMachines).toHaveBeenCalledWith({ userId: 'owner', scope: 'owner' })
    await expect(
      validateShortcutExecution(viewer, { ...onMachine, target: { kind: 'virtual-machine', hostId: 'gone', uuid } })
    ).rejects.toMatchObject({ code: 'not_found' })
    await expect(
      validateShortcutExecution({ ...viewer, permissions: { 'automations:run': true } }, onMachine)
    ).rejects.toMatchObject({ code: 'forbidden' })
    await expect(validateShortcutExecution(token, onMachine)).rejects.toThrow('virtual-machines:use')
    vi.mocked(requireFeature).mockRejectedValueOnce(new Error('off'))
    await expect(validateShortcutExecution(viewer, onMachine)).rejects.toThrow('off')
  })

  it('runs on the machine without looking it up first, and links what the account may open', async () => {
    await expect(executeShortcut(viewer, onMachine, invocation)).resolves.toEqual({
      runId: 'run',
      viewerHref: null,
      runHref: null
    })
    expect(workflows.run).toHaveBeenCalledWith('owner', 'workflow', {
      target: onMachine.target,
      shortcutInvocation: invocation
    })
    vi.mocked(virtualMachines.listMachines).mockRejectedValue(new Error('The host is away.'))
    const opener = {
      ...user,
      permissions: { ...permissions, 'virtual-machines:open-console': true, 'automations:manage': true }
    }
    await expect(executeShortcut(opener, onMachine, invocation)).resolves.toEqual({
      runId: 'run',
      viewerHref: `/viewer/vm/lab/${uuid}`,
      runHref: '/automations/workflows/workflow/runs/run'
    })
    await expect(
      executeShortcut(opener, { ...onMachine, presentation: 'stay-here' }, invocation)
    ).resolves.toMatchObject({ viewerHref: null })
  })

  it('writes the machine of a run to the activity log', async () => {
    await executeShortcut(viewer, onMachine, invocation)
    expect(recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'automation.run',
        details: {
          runId: 'run',
          targetKind: 'virtual-machine',
          targetHostId: 'lab',
          targetDeviceId: uuid,
          targetName: 'Build server',
          shortcutId: 'shortcut',
          shortcutRevision: 2
        }
      })
    )
  })

  it('saves and runs one for a container workspace of the account, and opens its screen', async () => {
    vi.mocked(workflows.get).mockResolvedValue(workflowFor('container-workspace'))
    vi.mocked(workspaces.list).mockResolvedValue({ workspaces: [{ id: 'w1', name: 'Firefox' }] } as never)
    const shortcut = (id: string): WorkflowShortcutInput => ({
      ...onMachine,
      target: { kind: 'container-workspace', id }
    })
    const owner = { ...user, permissions: { 'automations:run': true, 'container-workspaces:view': true } }
    await expect(validateShortcutExecution(owner, shortcut('w1'))).resolves.toMatchObject({ targetName: 'Firefox' })
    expect(workspaces.list).toHaveBeenCalledWith({ userId: 'owner', scope: 'owner' })
    await expect(validateShortcutExecution(owner, shortcut('gone'))).rejects.toMatchObject({ code: 'not_found' })
    await expect(validateShortcutExecution(viewer, shortcut('w1'))).rejects.toMatchObject({ code: 'forbidden' })
    await expect(validateShortcutExecution(token, shortcut('w1'))).rejects.toThrow('container-workspaces:use')
    await expect(executeShortcut(owner, shortcut('w1'), invocation)).resolves.toMatchObject({ viewerHref: null })
    const opener = { ...owner, permissions: { ...owner.permissions, 'container-workspaces:open': true } }
    await expect(executeShortcut(opener, shortcut('w1'), invocation)).resolves.toMatchObject({
      viewerHref: '/viewer/containers/w1'
    })
  })

  it('saves the container that was picked, and none that took its name', async () => {
    vi.mocked(workflows.get).mockResolvedValue(workflowFor('docker'))
    const picked = (id: string) => ({ ...onContainer, target: { kind: 'container' as const, name: 'web', id } })
    await expect(validateShortcutExecution(administrator, picked(containerId))).resolves.toMatchObject({
      targetName: 'web'
    })
    await expect(validateShortcutExecution(administrator, picked('0'.repeat(64)))).rejects.toMatchObject({
      code: 'conflict',
      messageValues: { reason: 'containerReplaced' }
    })
    vi.mocked(platform.listWorkflowContainers).mockResolvedValue([])
    await expect(validateShortcutExecution(administrator, onContainer)).rejects.toMatchObject({
      code: 'not_found',
      messageValues: { reason: 'containerLost' }
    })
    await expect(
      validateShortcutExecution(administrator, { ...onContainer, presentation: 'open-viewer-on-success' })
    ).rejects.toMatchObject({ code: 'validation' })
  })

  it('keeps containers from everybody but a signed-in administrator, also one who was one before', async () => {
    vi.mocked(workflows.get).mockResolvedValue(workflowFor('docker'))
    for (const account of [viewer, token]) {
      await expect(validateShortcutExecution(account, onContainer)).rejects.toMatchObject({ code: 'forbidden' })
      await expect(executeShortcut(account, onContainer, invocation)).rejects.toMatchObject({ code: 'forbidden' })
    }
    expect(platform.listWorkflowContainers).not.toHaveBeenCalled()
    expect(workflows.run).not.toHaveBeenCalled()
    await expect(executeShortcut(administrator, onContainer, invocation)).resolves.toMatchObject({ runId: 'run' })
    expect(platform.listWorkflowContainers).not.toHaveBeenCalled()
  })

  it('says why the engine refused the container of a run', async () => {
    vi.mocked(workflows.get).mockResolvedValue(workflowFor('docker'))
    vi.mocked(workflows.run).mockRejectedValue(new OrchestratorRequestError(runFailures.containerEngineAway, 503))
    await expect(executeShortcut(administrator, onContainer, invocation)).rejects.toMatchObject({
      code: 'upstream_unavailable',
      messageValues: { reason: 'containerEngineAway' }
    })
  })

  it('does not run a workflow that is for another type of machine', async () => {
    vi.mocked(workflows.get).mockResolvedValue(workflowFor('android'))
    for (const shortcut of [onMachine, onContainer])
      await expect(executeShortcut(administrator, shortcut, invocation)).rejects.toThrow(
        'This workflow is for Android and cannot run on a'
      )
  })
})
