import { beforeEach, expect, it, vi } from 'vitest'
import { orchestratorAppCatalogClient as apps } from '../applications/catalog-client'
import { externalDeviceClient as devices } from '../external-devices/client'
import { orchestratorAutomationsClient as workflows } from './client'
import { executeShortcut, validateShortcutExecution } from './shortcut-execution'
import type { WorkflowShortcutInput } from '@/shared/contracts/workflow-shortcut'

vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('../features', () => ({ requireFeature: vi.fn() }))
vi.mock('../applications/catalog-client', () => ({
  orchestratorAppCatalogClient: { listApplicationSummaries: vi.fn() }
}))
vi.mock('../external-devices/client', () => ({ externalDeviceClient: { get: vi.fn() } }))
vi.mock('./client', () => ({ orchestratorAutomationsClient: { get: vi.fn(), listCommands: vi.fn(), run: vi.fn() } }))

const user = {
  ownerUserId: 'owner',
  isPlatformAdmin: false,
  permissions: { 'automations:run': true, 'devices:use-external': true, 'applications:start': true },
  quotas: {}
} as Parameters<typeof executeShortcut>[0]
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
  vi.mocked(devices.get).mockResolvedValue(device as never)
  vi.mocked(workflows.run).mockResolvedValue({ id: 'run', targetDeviceId: 'target' } as never)
})

it('saves an offline device but binds a run and viewer to its verified attachment', async () => {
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
  for (const shortcut of [managed, external])
    await expect(validateShortcutExecution(user, shortcut)).rejects.toMatchObject({
      code: 'validation',
      message: 'This workflow is for virtual machines and cannot run on a device.'
    })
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
