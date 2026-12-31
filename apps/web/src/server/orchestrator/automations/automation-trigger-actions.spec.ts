import { runFailures } from '@rebroid/core/automation/run-failures'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { orchestratorAppCatalogClient } from '../applications/catalog-client'
import { OrchestratorRequestError } from '../request'
import {
  createAutomationTriggerAction,
  runAutomationTriggerAction,
  runAutomationTriggersAction,
  setAutomationTriggersEnabledAction,
  updateAutomationTriggerAction
} from './automation-trigger-actions'
import { orchestratorAutomationsClient } from './client'
import { readVisibleVirtualMachines } from './workflow-device-options'
import type {
  Automation,
  AutomationRun,
  AutomationTrigger,
  SaveAutomationTriggerInput
} from '@/shared/contracts/automation'
import type { PermissionId } from '@/shared/permissions/permissions'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('../applications/catalog-client', () => ({ orchestratorAppCatalogClient: { getViewerRuntime: vi.fn() } }))
vi.mock('./workflow-device-options', () => ({ readVisibleVirtualMachines: vi.fn() }))
vi.mock('./client', () => ({
  orchestratorAutomationsClient: {
    getTrigger: vi.fn(),
    get: vi.fn(),
    listCommands: vi.fn(),
    createTrigger: vi.fn(),
    updateTrigger: vi.fn(),
    runTrigger: vi.fn()
  }
}))

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(getCurrentUserContext).mockResolvedValue({
    ownerUserId: 'owner',
    permissions: { 'automations:manage': true }
  } as Awaited<ReturnType<typeof getCurrentUserContext>>)
  vi.mocked(orchestratorAutomationsClient.getTrigger).mockResolvedValue({
    id: 'trigger',
    automationId: 'workflow',
    targetDeviceId: 'app',
    target: { kind: 'device', id: 'app' },
    profileName: 'saved',
    profileMode: 'persistent'
  } as AutomationTrigger)
  vi.mocked(orchestratorAppCatalogClient.getViewerRuntime).mockResolvedValue({
    ownerUserId: 'owner',
    deviceId: 'app',
    kind: 'managed',
    runtimeId: null
  })
})

it('checks the saved profile for omitted fields in a trigger patch', async () => {
  await expect(
    updateAutomationTriggerAction({
      id: 'trigger',
      input: { enabled: true, profileName: undefined, profileMode: undefined }
    })
  ).resolves.toMatchObject({ ok: false, error: { code: 'forbidden' } })
  expect(orchestratorAppCatalogClient.getViewerRuntime).not.toHaveBeenCalled()
  expect(orchestratorAutomationsClient.updateTrigger).not.toHaveBeenCalled()
})

it('preserves explicit profile clears and audits only fields sent to the orchestrator', async () => {
  vi.mocked(orchestratorAutomationsClient.get).mockResolvedValue({
    machineInputs: [{ key: 'machine', type: 'android' }],
    definition: { spec: { inputs: [{ key: 'machine', type: 'android', required: true }], steps: [] } }
  } as unknown as Automation)
  vi.mocked(orchestratorAutomationsClient.listCommands).mockResolvedValue([])
  vi.mocked(orchestratorAutomationsClient.updateTrigger).mockResolvedValue({
    id: 'trigger',
    name: 'Daily',
    target: { kind: 'device', id: 'app' }
  } as AutomationTrigger)
  await updateAutomationTriggerAction({
    id: 'trigger',
    input: { profileMode: null, profileName: null, description: undefined }
  })
  expect(orchestratorAutomationsClient.updateTrigger).toHaveBeenCalledWith('owner', 'trigger', {
    profileMode: null,
    profileName: null
  })
  expect(recordAuditEvent).toHaveBeenCalledWith(
    expect.objectContaining({
      actorUserId: 'owner',
      resourceId: 'trigger',
      details: { fields: ['profileMode', 'profileName'] }
    })
  )
})

it('rejects malformed schedules before reading the workflow or saving', async () => {
  const input = {
    name: 'Daily',
    automationId: 'workflow',
    targetDeviceId: 'app',
    triggerType: 'schedule',
    triggerConfig: { cronExpression: '0 9 * * *', inputs: { __proto__x: 'value' }, shell: 'reboot' }
  } as unknown as SaveAutomationTriggerInput
  await expect(createAutomationTriggerAction(input)).resolves.toMatchObject({
    ok: false,
    error: {
      code: 'validation',
      fieldErrors: {
        'triggerConfig.inputs.__proto__x': [expect.any(String)],
        'triggerConfig.shell': ['Remove this unsupported field.']
      }
    }
  })
  await expect(
    updateAutomationTriggerAction({ id: 'trigger', input: { triggerConfig: { cronExpression: 'x'.repeat(121) } } })
  ).resolves.toMatchObject({ ok: false, error: { code: 'validation' } })
  expect(orchestratorAutomationsClient.getTrigger).not.toHaveBeenCalled()
  expect(orchestratorAutomationsClient.createTrigger).not.toHaveBeenCalled()
  expect(orchestratorAutomationsClient.updateTrigger).not.toHaveBeenCalled()
})

it('runs the other schedules when one needs a permission the account lacks', async () => {
  vi.mocked(getCurrentUserContext).mockResolvedValue({
    ownerUserId: 'owner',
    permissions: { 'automations:run': true }
  } as Awaited<ReturnType<typeof getCurrentUserContext>>)
  vi.mocked(orchestratorAutomationsClient.getTrigger).mockImplementation((_, id) =>
    Promise.resolve({
      id,
      automationId: 'workflow',
      targetDeviceId: 'app',
      target: { kind: 'device', id: 'app' },
      triggerConfig: { startPolicy: id === 'starts-device' ? 'start-if-needed' : 'require-running' }
    } as unknown as AutomationTrigger)
  )
  vi.mocked(orchestratorAutomationsClient.get).mockResolvedValue({
    machineInputs: [{ key: 'machine', type: 'android' }],
    definition: { spec: { inputs: [{ key: 'machine', type: 'android', required: true }], steps: [] } }
  } as unknown as Automation)
  vi.mocked(orchestratorAutomationsClient.listCommands).mockResolvedValue([])
  vi.mocked(orchestratorAutomationsClient.runTrigger).mockImplementation((_, id) =>
    Promise.resolve({ id: `run-${id}`, automationId: 'workflow' } as AutomationRun)
  )
  await expect(runAutomationTriggersAction(['first', 'starts-device', 'last'])).resolves.toMatchObject({
    ok: true,
    data: [
      { ok: true, data: { id: 'run-first' } },
      { ok: false, error: { code: 'forbidden' } },
      { ok: true, data: { id: 'run-last' } }
    ]
  })
  expect(vi.mocked(recordAuditEvent).mock.calls.map(([event]) => event.resourceId)).toEqual(['first', 'last'])
})

it('changes only the enabled state of the chosen schedules', async () => {
  vi.mocked(orchestratorAutomationsClient.getTrigger).mockResolvedValue({
    automationId: 'workflow',
    targetDeviceId: 'app',
    target: { kind: 'device', id: 'app' }
  } as AutomationTrigger)
  vi.mocked(orchestratorAutomationsClient.get).mockResolvedValue({
    machineInputs: [{ key: 'machine', type: 'android' }],
    definition: { spec: { inputs: [{ key: 'machine', type: 'android', required: true }], steps: [] } }
  } as unknown as Automation)
  vi.mocked(orchestratorAutomationsClient.listCommands).mockResolvedValue([])
  vi.mocked(orchestratorAutomationsClient.updateTrigger).mockImplementation((_, id) =>
    Promise.resolve({ id, name: id, target: { kind: 'device', id: 'app' } } as AutomationTrigger)
  )
  await expect(setAutomationTriggersEnabledAction(['first', 'last'], false)).resolves.toMatchObject({
    ok: true,
    data: [{ ok: true }, { ok: true }]
  })
  expect(vi.mocked(orchestratorAutomationsClient.updateTrigger).mock.calls).toEqual([
    ['owner', 'first', { enabled: false }],
    ['owner', 'last', { enabled: false }]
  ])
})

it('still pauses and renames a schedule whose workflow is now for virtual machines, and nothing more', async () => {
  vi.mocked(orchestratorAutomationsClient.get).mockResolvedValue({
    machineInputs: [{ key: 'machine', type: 'virtual-machine' }],
    definition: { spec: { inputs: [{ key: 'machine', type: 'virtual-machine', required: true }], steps: [] } }
  } as unknown as Automation)
  vi.mocked(orchestratorAutomationsClient.listCommands).mockResolvedValue([])
  vi.mocked(orchestratorAutomationsClient.updateTrigger).mockResolvedValue({
    id: 'trigger',
    target: { kind: 'device', id: 'app' }
  } as AutomationTrigger)
  vi.mocked(orchestratorAutomationsClient.getTrigger).mockResolvedValue({
    automationId: 'workflow',
    targetDeviceId: 'app',
    target: { kind: 'device', id: 'app' }
  } as AutomationTrigger)
  await expect(
    updateAutomationTriggerAction({ id: 'trigger', input: { name: 'Paused', enabled: false } })
  ).resolves.toMatchObject({
    ok: true
  })
  for (const changed of [{ targetDeviceId: 'other' }, { automationId: 'another' }])
    await expect(updateAutomationTriggerAction({ id: 'trigger', input: changed })).resolves.toMatchObject({
      ok: false,
      error: { message: 'This workflow is for virtual machines and cannot run on a device.' }
    })
  expect(orchestratorAutomationsClient.updateTrigger).toHaveBeenCalledTimes(1)
})

describe('on a virtual machine', () => {
  const uuid = '1b671a64-40d5-491e-99b0-da01ff1f3341'
  const target = { kind: 'virtual-machine', hostId: 'lab', uuid } as const
  const stored = {
    id: 'trigger',
    name: 'Nightly',
    automationId: 'workflow',
    targetDeviceId: uuid,
    target,
    profileMode: null,
    profileName: null,
    triggerConfig: { cronExpression: '0 2 * * *' }
  } as unknown as AutomationTrigger
  const input: SaveAutomationTriggerInput = {
    name: 'Nightly',
    automationId: 'workflow',
    target,
    triggerType: 'schedule',
    triggerConfig: { cronExpression: '0 2 * * *' }
  }
  const signIn = (...granted: PermissionId[]) =>
    vi.mocked(getCurrentUserContext).mockResolvedValue({
      ownerUserId: 'owner',
      permissions: Object.fromEntries(granted.map(permission => [permission, true]))
    } as unknown as Awaited<ReturnType<typeof getCurrentUserContext>>)
  const workflowFor = (type: 'android' | 'virtual-machine', uses = 'machine.start') =>
    vi.mocked(orchestratorAutomationsClient.get).mockResolvedValue({
      machineInputs: [{ key: 'machine', type }],
      definition: { spec: { inputs: [{ key: 'machine', type, required: true }], steps: [{ id: 'a', uses, with: {} }] } }
    } as unknown as Automation)
  const details = {
    targetKind: 'virtual-machine',
    targetHostId: 'lab',
    targetDeviceId: uuid,
    targetName: 'Build server'
  }

  beforeEach(() => {
    signIn('automations:manage', 'automations:run', 'virtual-machines:view', 'virtual-machines:start')
    workflowFor('virtual-machine')
    vi.mocked(orchestratorAutomationsClient.listCommands, { partial: true, deep: true }).mockResolvedValue([
      { uses: 'machine.start', needs: ['start'], requiredPermissions: [], administratorOnly: false }
    ])
    vi.mocked(readVisibleVirtualMachines, { partial: true, deep: true }).mockResolvedValue({
      machines: [
        { hostId: 'attic', uuid, name: 'copy' },
        { hostId: 'lab', uuid, name: 'vm-1', displayName: 'Build server' }
      ]
    })
    vi.mocked(orchestratorAutomationsClient.getTrigger).mockResolvedValue(stored)
    vi.mocked(orchestratorAutomationsClient.createTrigger).mockResolvedValue(stored)
    vi.mocked(orchestratorAutomationsClient.updateTrigger).mockResolvedValue(stored)
    vi.mocked(orchestratorAutomationsClient.runTrigger).mockResolvedValue({
      id: 'run',
      automationId: 'workflow',
      targetDeviceId: uuid
    } as AutomationRun)
  })

  it('creates and runs a schedule without asking about a device, and records the machine', async () => {
    await expect(createAutomationTriggerAction(input)).resolves.toMatchObject({ ok: true })
    expect(orchestratorAutomationsClient.createTrigger).toHaveBeenCalledExactlyOnceWith('owner', input)
    await expect(runAutomationTriggersAction(['trigger'])).resolves.toMatchObject({ data: [{ ok: true }] })
    expect(orchestratorAppCatalogClient.getViewerRuntime).not.toHaveBeenCalled()
    expect(vi.mocked(recordAuditEvent).mock.calls.map(([event]) => event.details)).toEqual([
      { automationId: 'workflow', ...details },
      { runId: 'run', ...details }
    ])
  })

  it('needs the permission for the machine and for each step, as a manual run does', async () => {
    const refused = { ok: false, error: { status: 403 } }
    signIn('automations:manage', 'virtual-machines:start')
    await expect(createAutomationTriggerAction(input)).resolves.toMatchObject(refused)
    signIn('automations:manage', 'virtual-machines:view')
    await expect(createAutomationTriggerAction(input)).resolves.toMatchObject(refused)
    await expect(updateAutomationTriggerAction({ id: 'trigger', input: { enabled: true } })).resolves.toMatchObject(
      refused
    )
    expect(orchestratorAutomationsClient.createTrigger).not.toHaveBeenCalled()
    expect(orchestratorAutomationsClient.updateTrigger).not.toHaveBeenCalled()
  })

  it('refuses a request that names two machines or none', async () => {
    const { target: _, ...untargeted } = input
    const refused = { ok: false, error: { code: 'validation' } }
    await expect(createAutomationTriggerAction({ ...input, targetDeviceId: 'app' })).resolves.toMatchObject(refused)
    await expect(createAutomationTriggerAction(untargeted)).resolves.toMatchObject(refused)
    await expect(
      updateAutomationTriggerAction({ id: 'trigger', input: { target, targetDeviceId: 'app' } })
    ).resolves.toMatchObject(refused)
    expect(orchestratorAutomationsClient.getTrigger).not.toHaveBeenCalled()
    expect(orchestratorAutomationsClient.createTrigger).not.toHaveBeenCalled()
    expect(orchestratorAutomationsClient.updateTrigger).not.toHaveBeenCalled()
  })

  it('keeps a schedule editable after its workflow changed type, but not on another host or workflow', async () => {
    workflowFor('android')
    await expect(updateAutomationTriggerAction({ id: 'trigger', input: { name: 'Renamed' } })).resolves.toMatchObject({
      ok: true
    })
    for (const changed of [{ target: { ...target, hostId: 'attic' } }, { automationId: 'another' }])
      await expect(updateAutomationTriggerAction({ id: 'trigger', input: changed })).resolves.toMatchObject({
        ok: false,
        error: { message: 'This workflow is for Android and cannot run on a virtual machine.' }
      })
    expect(orchestratorAutomationsClient.updateTrigger).toHaveBeenCalledTimes(1)
  })

  it.each([
    [runFailures.hostAway, 409, 'conflict', 'hostAway', 'upstream_unavailable'],
    [runFailures.containerEngineAway, 409, 'conflict', 'containerEngineAway', 'upstream_unavailable'],
    [runFailures.hostRemoved, 404, 'not_found', 'hostRemoved', 'not_found'],
    [runFailures.virtualMachinesOff, 409, 'feature_disabled', 'virtualMachinesOff', 'conflict'],
    [runFailures.virtualMachineBusy, 409, 'workflow_machine_busy', 'virtualMachineBusy', 'conflict']
  ])('says why it cannot run now: %s', async (message, status, sent, reason, code) => {
    const refusal = new OrchestratorRequestError(message, status, 'request', { code: sent })
    vi.mocked(orchestratorAutomationsClient.runTrigger).mockRejectedValue(refusal)
    await expect(runAutomationTriggerAction('trigger')).resolves.toMatchObject({
      ok: false,
      error: { code, status, messageKey: 'sharedUi.runFailure.reason', messageValues: { reason } }
    })
  })

  it('pauses a schedule that the account may no longer run', async () => {
    signIn('automations:manage')
    await expect(updateAutomationTriggerAction({ id: 'trigger', input: { enabled: false } })).resolves.toMatchObject({
      ok: true
    })
    // The form sends the revision it was opened with.
    await expect(
      updateAutomationTriggerAction({ id: 'trigger', input: { inputRevision: 0, enabled: false } })
    ).resolves.toMatchObject({ ok: true })
    expect(orchestratorAutomationsClient.updateTrigger).toHaveBeenLastCalledWith('owner', 'trigger', {
      inputRevision: 0,
      enabled: false
    })
    expect(orchestratorAutomationsClient.get).not.toHaveBeenCalled()
    await expect(
      updateAutomationTriggerAction({ id: 'trigger', input: { inputRevision: 0, enabled: true } })
    ).resolves.toMatchObject({
      ok: false
    })
  })
})

it('edits a schedule whose device is gone, and refuses a new device that does not exist', async () => {
  vi.mocked(orchestratorAutomationsClient.getTrigger).mockResolvedValue({
    automationId: 'workflow',
    targetDeviceId: 'app',
    target: { kind: 'device', id: 'app' }
  } as AutomationTrigger)
  vi.mocked(orchestratorAutomationsClient.get).mockResolvedValue({
    machineInputs: [{ key: 'machine', type: 'android' }],
    definition: { spec: { inputs: [{ key: 'machine', type: 'android', required: true }], steps: [] } }
  } as unknown as Automation)
  vi.mocked(orchestratorAutomationsClient.listCommands).mockResolvedValue([])
  vi.mocked(orchestratorAutomationsClient.updateTrigger).mockResolvedValue({
    id: 'trigger',
    target: { kind: 'device', id: 'app' }
  } as AutomationTrigger)
  const edit = () => updateAutomationTriggerAction({ id: 'trigger', input: { name: 'Renamed' } })
  vi.mocked(orchestratorAppCatalogClient.getViewerRuntime).mockRejectedValue(new OrchestratorRequestError('Gone', 404))
  await expect(edit()).resolves.toMatchObject({ ok: true })
  await expect(
    updateAutomationTriggerAction({ id: 'trigger', input: { target: { kind: 'device', id: 'other' } } })
  ).resolves.toMatchObject({ ok: false })
  vi.mocked(orchestratorAppCatalogClient.getViewerRuntime).mockRejectedValue(new OrchestratorRequestError('Away', 503))
  await expect(edit()).resolves.toMatchObject({ ok: false })
  expect(orchestratorAutomationsClient.updateTrigger).toHaveBeenCalledTimes(1)
})
