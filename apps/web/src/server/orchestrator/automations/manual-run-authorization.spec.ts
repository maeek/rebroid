import { beforeEach, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { getCurrentUser } from '@/server/auth/authorization'
import { orchestratorAppCatalogClient } from '../applications/catalog-client'
import { externalDeviceClient } from '../external-devices/client'
import { OrchestratorRequestError } from '../request'
import { draftWorkflowFromAdHocRunAction } from './automation-management-actions'
import {
  runAdHocAiAutomationAction,
  runAutomationAction,
  runAutomationFromEditorAction,
  runOnMachineAction
} from './automation-run-actions'
import { runAutomationTriggerAction } from './automation-trigger-actions'
import { orchestratorAutomationsClient } from './client'
import { readVisibleVirtualMachines } from './workflow-device-options'
import type { PermissionMap } from '@/shared/permissions/permissions'
import type { TargetCapability } from '@rebroid/core/automation/target-capabilities'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/auth/authorization', () => ({ getCurrentUser: vi.fn() }))
vi.mock('../applications/catalog-client', () => ({ orchestratorAppCatalogClient: { getViewerRuntime: vi.fn() } }))
vi.mock('../external-devices/client', () => ({ externalDeviceClient: { get: vi.fn() } }))
vi.mock('./workflow-device-options', () => ({ readVisibleVirtualMachines: vi.fn() }))
vi.mock('./client', () => ({
  orchestratorAutomationsClient: {
    get: vi.fn(),
    getRun: vi.fn(),
    getTrigger: vi.fn(),
    listCommands: vi.fn(),
    run: vi.fn(),
    runAdHocAi: vi.fn(),
    runTrigger: vi.fn(),
    validateYaml: vi.fn()
  }
}))

function signIn(effectivePermissions: PermissionMap, id = 'owner') {
  vi.mocked(getCurrentUser).mockResolvedValue({ id, name: 'admin', effectivePermissions } as Awaited<
    ReturnType<typeof getCurrentUser>
  >)
}

beforeEach(() => {
  vi.resetAllMocks()
  signIn({ 'automations:run': true, 'automations:run-ai': true, 'devices:use-external': true })
  vi.mocked(orchestratorAppCatalogClient.getViewerRuntime).mockResolvedValue({
    deviceId: 'target',
    ownerUserId: 'owner',
    kind: 'managed',
    runtimeId: null
  })
  vi.mocked(orchestratorAutomationsClient.get).mockResolvedValue({
    id: 'workflow',
    definition: { spec: { inputs: [{ key: 'machine', type: 'android', required: true }], steps: [] } }
  } as never)
  vi.mocked(orchestratorAutomationsClient.listCommands).mockResolvedValue([])
  vi.mocked(readVisibleVirtualMachines).mockResolvedValue(null)
  vi.mocked(orchestratorAutomationsClient.run).mockResolvedValue({ id: 'accepted' } as never)
})

it('denies a missing session, an empty account ID, or missing run permission before target lookup', async () => {
  vi.mocked(getCurrentUser).mockRejectedValueOnce(new Error('Sign in'))
  const run = () => runAutomationAction({ id: 'workflow', input: { targetDeviceId: 'target' } })
  await expect(run()).resolves.toMatchObject({ ok: false, error: { code: 'internal' } })
  signIn({ 'automations:run': true }, '')
  await expect(run()).resolves.toMatchObject({ ok: false, error: { status: 401 } })
  signIn({})
  await expect(run()).resolves.toMatchObject({ ok: false, error: { status: 403 } })
  expect(orchestratorAppCatalogClient.getViewerRuntime).not.toHaveBeenCalled()
  expect(orchestratorAutomationsClient.run).not.toHaveBeenCalled()
})

it('requires a target owned by the account before reading the workflow or queuing', async () => {
  await expect(runAutomationAction({ id: 'workflow', input: { targetDeviceId: '' } })).resolves.toMatchObject({
    ok: false,
    error: { status: 400 }
  })
  vi.mocked(orchestratorAppCatalogClient.getViewerRuntime).mockResolvedValue({
    deviceId: 'target',
    kind: 'managed',
    ownerUserId: 'other',
    runtimeId: null
  })
  await expect(runAutomationAction({ id: 'workflow', input: { targetDeviceId: 'target' } })).resolves.toMatchObject({
    ok: false,
    error: { status: 403 }
  })
  expect(orchestratorAutomationsClient.get).not.toHaveBeenCalled()
  expect(orchestratorAutomationsClient.run).not.toHaveBeenCalled()
})

it('requires startup permission on manual starts and permits attaching to the current managed profile', async () => {
  const input = { targetDeviceId: 'target', startPolicy: 'start-if-needed' } as const
  await expect(runAutomationAction({ id: 'workflow', input })).resolves.toMatchObject({
    ok: false,
    error: { status: 403 }
  })
  await expect(runAdHocAiAutomationAction({ ...input, prompt: 'test' })).resolves.toMatchObject({
    ok: false,
    error: { status: 403 }
  })
  expect(orchestratorAppCatalogClient.getViewerRuntime).not.toHaveBeenCalled()
  vi.mocked(orchestratorAutomationsClient.getTrigger).mockResolvedValue({
    target: { kind: 'device', id: 'target' },
    triggerConfig: { startPolicy: 'start-if-needed' }
  } as never)
  await expect(runAutomationTriggerAction('trigger')).resolves.toMatchObject({ ok: false, error: { status: 403 } })
  expect(orchestratorAutomationsClient.run).not.toHaveBeenCalled()
  expect(orchestratorAutomationsClient.runTrigger).not.toHaveBeenCalled()
  expect(orchestratorAutomationsClient.runAdHocAi).not.toHaveBeenCalled()
  const attach = { targetDeviceId: 'target', startPolicy: 'require-running', useCurrentProfile: true } as const
  await runAutomationAction({ id: 'workflow', input: attach })
  expect(orchestratorAutomationsClient.run).toHaveBeenCalledExactlyOnceWith('owner', 'workflow', attach)
})

it('returns a recoverable form conflict when the input revision changed during authorization', async () => {
  vi.mocked(orchestratorAutomationsClient.run).mockRejectedValue(
    new OrchestratorRequestError('Workflow inputs changed.', 409, 'request', { code: 'workflow_inputs_changed' })
  )
  const input = { targetDeviceId: 'target', inputs: { key: 'fixture' }, inputRevision: 7 }
  await expect(runAutomationAction({ id: 'workflow', input })).resolves.toMatchObject({
    ok: true,
    data: { staleInputs: true }
  })
  expect(orchestratorAutomationsClient.run).toHaveBeenCalledExactlyOnceWith('owner', 'workflow', input)
})

it('requires the current ready attachment for manual external runs', async () => {
  const currentAttachment = '5f0c2a4e-8b9d-4c1e-9a7f-3d2b1c0e4f5a'
  const staleAttachment = '0b7e6d5c-4a3b-4c2d-8e1f-9a8b7c6d5e4f'
  vi.mocked(orchestratorAppCatalogClient.getViewerRuntime).mockRejectedValue(
    new OrchestratorRequestError('Unknown managed device', 404)
  )
  vi.mocked(externalDeviceClient.get).mockResolvedValue({
    ownerUserId: 'owner',
    transport: 'tcp',
    connection: { state: 'ready', attachmentId: currentAttachment }
  } as never)
  const run = (attachmentId?: string) =>
    runAutomationAction({ id: 'workflow', input: { targetDeviceId: 'target', attachmentId } })
  await expect(run()).resolves.toMatchObject({ ok: false, error: { status: 409 } })
  await expect(run(staleAttachment)).resolves.toMatchObject({ ok: false, error: { status: 409 } })
  await expect(run('not-an-attachment')).resolves.toMatchObject({
    ok: false,
    error: { status: 400, code: 'validation' }
  })
  expect(orchestratorAutomationsClient.run).not.toHaveBeenCalled()
  await run(currentAttachment)
  expect(orchestratorAutomationsClient.run).toHaveBeenCalledExactlyOnceWith('owner', 'workflow', {
    targetDeviceId: 'target',
    attachmentId: currentAttachment
  })
})

it('requires run permission before reading AI history for a workflow draft', async () => {
  signIn({ 'automations:manage': true, 'automations:run-ai': true })
  await expect(draftWorkflowFromAdHocRunAction({ runId: 'run' })).rejects.toMatchObject({ status: 403 })
  expect(orchestratorAutomationsClient.getRun).not.toHaveBeenCalled()
})

it('runs an editor draft only with edit permission and checks the draft steps, not the saved ones', async () => {
  const draft = 'apiVersion: rebroid.io/automation/v3'
  vi.mocked(orchestratorAutomationsClient.validateYaml).mockResolvedValue({
    valid: true,
    definition: {
      spec: {
        inputs: [{ key: 'machine', type: 'android', required: true }],
        steps: [{ id: 'shell', uses: 'android.adbShell', with: {} }]
      }
    },
    yaml: draft,
    errors: []
  } as never)
  vi.mocked(orchestratorAutomationsClient.listCommands).mockResolvedValue([
    { uses: 'android.adbShell', requiredPermissions: ['automations:run-adb-shell'], needs: ['shell'] }
  ] as never)
  const input = { targetDeviceId: 'target', useCurrentProfile: true } as const
  await expect(runAutomationFromEditorAction({ id: 'workflow', input, yaml: draft })).resolves.toMatchObject({
    ok: false,
    error: { status: 403 }
  })
  expect(orchestratorAutomationsClient.validateYaml).not.toHaveBeenCalled()

  signIn({ 'automations:run': true, 'automations:manage': true })
  await expect(runAutomationFromEditorAction({ id: 'workflow', input, yaml: draft })).resolves.toMatchObject({
    ok: false,
    error: { status: 403 }
  })
  expect(orchestratorAutomationsClient.run).not.toHaveBeenCalled()

  signIn({ 'automations:run': true, 'automations:manage': true, 'automations:run-adb-shell': true })
  await runAutomationFromEditorAction({ id: 'workflow', input, yaml: draft })
  expect(orchestratorAutomationsClient.run).toHaveBeenCalledExactlyOnceWith('owner', 'workflow', {
    ...input,
    draftYaml: draft
  })
})

it('rejects a draft with errors before reaching the device', async () => {
  signIn({ 'automations:run': true, 'automations:manage': true })
  vi.mocked(orchestratorAutomationsClient.validateYaml).mockResolvedValue({
    valid: false,
    definition: null,
    yaml: null,
    errors: ['spec.steps must contain at least one step.']
  })
  await expect(
    runAutomationFromEditorAction({ id: 'workflow', input: { targetDeviceId: 'target' }, yaml: 'kind: Workflow' })
  ).resolves.toMatchObject({ ok: false, error: { code: 'validation' } })
  expect(orchestratorAppCatalogClient.getViewerRuntime).not.toHaveBeenCalled()
  expect(orchestratorAutomationsClient.run).not.toHaveBeenCalled()
})

it("runs from the editor on the external device's current verified connection", async () => {
  const currentAttachment = '5f0c2a4e-8b9d-4c1e-9a7f-3d2b1c0e4f5a'
  vi.mocked(orchestratorAppCatalogClient.getViewerRuntime).mockRejectedValue(
    new OrchestratorRequestError('Unknown managed device', 404)
  )
  vi.mocked(externalDeviceClient.get).mockResolvedValue({
    ownerUserId: 'owner',
    transport: 'tcp',
    connection: { state: 'ready', attachmentId: currentAttachment }
  } as never)
  await runAutomationFromEditorAction({ id: 'workflow', input: { targetDeviceId: 'target' } })
  expect(orchestratorAutomationsClient.run).toHaveBeenCalledExactlyOnceWith('owner', 'workflow', {
    targetDeviceId: 'target',
    attachmentId: currentAttachment
  })
})

const uuid = '7d1c0c5e-0000-4000-8000-000000000001'
const onVirtualMachine = { target: { kind: 'virtual-machine' as const, hostId: 'lab', uuid } }

it('runs on a virtual machine only a workflow for them, with the permission of every step', async () => {
  const command = (uses: string, needs: TargetCapability[]) => ({
    uses,
    needs,
    requiredPermissions: [],
    administratorOnly: false
  })
  vi.mocked(orchestratorAutomationsClient.listCommands, { partial: true, deep: true }).mockResolvedValue([
    command('machine.start', ['start']),
    command('android.tap', ['android'])
  ])
  const steps = (uses: string, type = 'virtual-machine') =>
    vi.mocked(orchestratorAutomationsClient.get).mockResolvedValue({
      id: 'workflow',
      definition: {
        spec: { inputs: [{ key: 'machine', type, required: true }], steps: [{ id: 'step', uses, with: {} }] }
      }
    } as never)
  const run = () => runOnMachineAction({ id: 'workflow', input: onVirtualMachine })
  steps('machine.start')
  const refused = { ok: false, error: { status: 403 } }
  await expect(run()).resolves.toMatchObject(refused)
  signIn({ 'automations:run': true, 'virtual-machines:view': true })
  await expect(run()).resolves.toMatchObject(refused)
  signIn({ 'automations:run': true, 'virtual-machines:view': true, 'virtual-machines:start': true })
  steps('android.tap')
  await expect(run()).resolves.toMatchObject({ ok: false, error: { code: 'validation' } })
  expect(orchestratorAutomationsClient.run).not.toHaveBeenCalled()
  steps('machine.start', 'android')
  await expect(run()).resolves.toMatchObject({ ok: false, error: { code: 'validation' } })
  expect(orchestratorAutomationsClient.run).not.toHaveBeenCalled()
  steps('machine.start')
  await expect(run()).resolves.toMatchObject({ ok: true })
  expect(orchestratorAutomationsClient.run).toHaveBeenCalledExactlyOnceWith('owner', 'workflow', onVirtualMachine)
  expect(orchestratorAppCatalogClient.getViewerRuntime).not.toHaveBeenCalled()
})

it('records the name of the virtual machine a run is on', async () => {
  vi.mocked(orchestratorAutomationsClient.get).mockResolvedValue({
    id: 'workflow',
    definition: { spec: { inputs: [{ key: 'machine', type: 'virtual-machine', required: true }], steps: [] } }
  } as never)
  signIn({ 'automations:run': true, 'virtual-machines:view': true })
  vi.mocked(orchestratorAutomationsClient.run, { partial: true }).mockResolvedValue({
    id: 'run',
    targetKind: 'virtual-machine',
    targetHostId: 'lab',
    targetDeviceId: uuid
  })
  vi.mocked(readVisibleVirtualMachines, { partial: true, deep: true }).mockResolvedValue({
    machines: [
      { hostId: 'attic', uuid, name: 'copy' },
      { hostId: 'lab', uuid, name: 'vm-1', displayName: 'Build server' }
    ]
  })
  await runOnMachineAction({ id: 'workflow', input: onVirtualMachine })
  expect(vi.mocked(recordAuditEvent).mock.calls[0][0].details).toEqual({
    runId: 'run',
    targetKind: 'virtual-machine',
    targetHostId: 'lab',
    targetDeviceId: uuid,
    targetName: 'Build server'
  })
})

it('refuses profile and start options for a virtual machine', async () => {
  signIn({ 'automations:run': true, 'virtual-machines:view': true })
  const options = { ...onVirtualMachine, startPolicy: 'start-if-needed' }
  await expect(runOnMachineAction({ id: 'workflow', input: options })).resolves.toMatchObject({
    ok: false,
    error: { status: 400 }
  })
  expect(orchestratorAutomationsClient.run).not.toHaveBeenCalled()
})

it('needs the manage permission to run an unsaved draft on a virtual machine', async () => {
  signIn({ 'automations:run': true, 'virtual-machines:view': true })
  const run = () => runOnMachineAction({ id: 'workflow', input: onVirtualMachine, yaml: 'kind: Workflow' })
  await expect(run()).resolves.toMatchObject({ ok: false, error: { status: 403 } })
  signIn({ 'automations:run': true, 'automations:manage': true, 'virtual-machines:view': true })
  vi.mocked(orchestratorAutomationsClient.validateYaml, { partial: true }).mockResolvedValue({
    definition: { spec: { inputs: [{ key: 'machine', type: 'virtual-machine', required: true }], steps: [] } } as never
  })
  await expect(run()).resolves.toMatchObject({ ok: true })
  expect(orchestratorAutomationsClient.run).toHaveBeenCalledExactlyOnceWith('owner', 'workflow', {
    ...onVirtualMachine,
    draftYaml: 'kind: Workflow'
  })
})
