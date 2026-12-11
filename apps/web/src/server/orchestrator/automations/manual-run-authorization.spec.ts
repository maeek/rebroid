import { beforeEach, expect, it, vi } from 'vitest'
import { getCurrentUser } from '@/server/auth/authorization'
import { orchestratorAppCatalogClient } from '../applications/catalog-client'
import { externalDeviceClient } from '../external-devices/client'
import { OrchestratorRequestError } from '../request'
import { draftWorkflowFromAdHocRunAction } from './automation-management-actions'
import { runAdHocAiAutomationAction, runAutomationAction } from './automation-run-actions'
import { runAutomationTriggerAction } from './automation-trigger-actions'
import { orchestratorAutomationsClient } from './client'
import type { PermissionMap } from '@/shared/permissions/permissions'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/auth/authorization', () => ({ getCurrentUser: vi.fn() }))
vi.mock('../applications/catalog-client', () => ({ orchestratorAppCatalogClient: { getViewerRuntime: vi.fn() } }))
vi.mock('../external-devices/client', () => ({ externalDeviceClient: { get: vi.fn() } }))
vi.mock('./client', () => ({
  orchestratorAutomationsClient: {
    get: vi.fn(),
    getRun: vi.fn(),
    getTrigger: vi.fn(),
    listCommands: vi.fn(),
    run: vi.fn(),
    runAdHocAi: vi.fn(),
    runTrigger: vi.fn()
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
    definition: { spec: { steps: [] } }
  } as never)
  vi.mocked(orchestratorAutomationsClient.listCommands).mockResolvedValue([])
  vi.mocked(orchestratorAutomationsClient.run).mockResolvedValue({ id: 'accepted' } as never)
})

it('denies a missing session, an empty account ID, or missing run permission before target lookup', async () => {
  vi.mocked(getCurrentUser).mockRejectedValueOnce(new Error('Sign in'))
  const run = () => runAutomationAction('workflow', { targetDeviceId: 'target' })
  await expect(run()).rejects.toThrow('Sign in')
  signIn({ 'automations:run': true }, '')
  await expect(run()).rejects.toMatchObject({ status: 401 })
  signIn({})
  await expect(run()).rejects.toMatchObject({ status: 403 })
  expect(orchestratorAppCatalogClient.getViewerRuntime).not.toHaveBeenCalled()
  expect(orchestratorAutomationsClient.run).not.toHaveBeenCalled()
})

it('requires a target owned by the account before reading the workflow or queuing', async () => {
  await expect(runAutomationAction('workflow', { targetDeviceId: '' })).rejects.toMatchObject({ status: 400 })
  vi.mocked(orchestratorAppCatalogClient.getViewerRuntime).mockResolvedValue({
    deviceId: 'target',
    kind: 'managed',
    ownerUserId: 'other',
    runtimeId: null
  })
  await expect(runAutomationAction('workflow', { targetDeviceId: 'target' })).rejects.toMatchObject({ status: 403 })
  expect(orchestratorAutomationsClient.get).not.toHaveBeenCalled()
  expect(orchestratorAutomationsClient.run).not.toHaveBeenCalled()
})

it('requires startup permission on manual starts and permits attaching to the current managed profile', async () => {
  const input = { targetDeviceId: 'target', startPolicy: 'start-if-needed' } as const
  await expect(runAutomationAction('workflow', input)).rejects.toMatchObject({ status: 403 })
  await expect(runAdHocAiAutomationAction({ ...input, prompt: 'test' })).rejects.toMatchObject({ status: 403 })
  expect(orchestratorAppCatalogClient.getViewerRuntime).not.toHaveBeenCalled()
  vi.mocked(orchestratorAutomationsClient.getTrigger).mockResolvedValue({
    triggerConfig: { startPolicy: 'start-if-needed' }
  } as never)
  await expect(runAutomationTriggerAction('trigger')).resolves.toMatchObject({ ok: false, error: { status: 403 } })
  expect(orchestratorAutomationsClient.run).not.toHaveBeenCalled()
  expect(orchestratorAutomationsClient.runTrigger).not.toHaveBeenCalled()
  expect(orchestratorAutomationsClient.runAdHocAi).not.toHaveBeenCalled()
  const attach = { targetDeviceId: 'target', startPolicy: 'require-running', useCurrentProfile: true } as const
  await runAutomationAction('workflow', attach)
  expect(orchestratorAutomationsClient.run).toHaveBeenCalledExactlyOnceWith('owner', 'workflow', attach)
})

it('returns a recoverable form conflict when the input revision changed during authorization', async () => {
  vi.mocked(orchestratorAutomationsClient.run).mockRejectedValue(
    new OrchestratorRequestError('Workflow inputs changed.', 409, 'request', { code: 'workflow_inputs_changed' })
  )
  const input = { targetDeviceId: 'target', inputs: { key: 'fixture' }, inputRevision: 7 }
  await expect(runAutomationAction('workflow', input)).resolves.toEqual({ staleInputs: true })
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
  const run = (attachmentId?: string) => runAutomationAction('workflow', { targetDeviceId: 'target', attachmentId })
  await expect(run()).rejects.toMatchObject({ status: 409 })
  await expect(run(staleAttachment)).rejects.toMatchObject({ status: 409 })
  await expect(run('not-an-attachment')).rejects.toMatchObject({ status: 400, code: 'validation' })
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
