import { runFailures } from '@rebroid/core/automation/run-failures'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { allPermissionIds } from '@/shared/permissions/permissions'
import { orchestratorAppCatalogClient } from '../applications/catalog-client'
import { externalDeviceClient } from '../external-devices/client'
import { OrchestratorRequestError } from '../request'
import { listPermittedAutomationCommands, listCommandsFor } from './action-helpers'
import { deleteAutomationAction, saveAutomationAction } from './automation-management-actions'
import { runAutomationFromEditorAction, runOnMachineAction } from './automation-run-actions'
import {
  createAutomationTriggerAction,
  deleteAutomationTriggerAction,
  runAutomationTriggerAction,
  updateAutomationTriggerAction
} from './automation-trigger-actions'
import { orchestratorAutomationsClient as client } from './client'
import type { ApiTokenScope } from '@/shared/contracts/api-token'
import type { SaveAutomationTriggerInput } from '@/shared/contracts/automation'
import type { AutomationDefinitionStep } from '@rebroid/core/automation/definition'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/server/persistence/access-rules-repository', () => ({
  readAccessRules: () => ({ dockerContainers: false })
}))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('../applications/catalog-client', () => ({ orchestratorAppCatalogClient: { getViewerRuntime: vi.fn() } }))
vi.mock('../external-devices/client', () => ({ externalDeviceClient: { get: vi.fn() } }))
vi.mock('./client', () => ({
  orchestratorAutomationsClient: {
    create: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
    get: vi.fn(),
    run: vi.fn(),
    listCommands: vi.fn(),
    validateYaml: vi.fn(),
    getTrigger: vi.fn(),
    createTrigger: vi.fn(),
    updateTrigger: vi.fn(),
    removeTrigger: vi.fn(),
    runTrigger: vi.fn()
  }
}))

type Account = Awaited<ReturnType<typeof getCurrentUserContext>>
const everyPermission = Object.fromEntries(allPermissionIds.map(permission => [permission, true]))
const accounts = {
  administrator: { isPlatformAdmin: true },
  'an account with every permission': { isPlatformAdmin: false },
  "an administrator's API token": {
    isPlatformAdmin: true,
    tokenId: 'token',
    scopes: ['containers:use'] as ApiTokenScope[]
  }
}
const signIn = (account: keyof typeof accounts) => {
  const user = { ownerUserId: 'owner', permissions: everyPermission, ...accounts[account] } as Account
  vi.mocked(getCurrentUserContext).mockResolvedValue(user)
  return user
}

const containerId = 'c'.repeat(64)
const target = { kind: 'container', name: 'db', id: containerId } as const
const command: AutomationDefinitionStep = { id: 'dump', uses: 'container.exec', with: { command: ['id'] } }
const workflowFor = (type: WorkflowMachineType, ...steps: AutomationDefinitionStep[]) => {
  const definition = { spec: { inputs: [{ key: 'machine', type, required: true }], steps } } as never
  vi.mocked(client.get, { partial: true }).mockResolvedValue({
    id: 'workflow',
    name: 'Nightly',
    machineInputs: [{ key: 'machine', type }],
    definition
  })
  vi.mocked(client.validateYaml).mockResolvedValue({ valid: true, definition, yaml: 'kind: Workflow', errors: [] })
}
const schedule: SaveAutomationTriggerInput = {
  name: 'Nightly',
  automationId: 'workflow',
  target,
  triggerType: 'schedule',
  triggerConfig: { cronExpression: '0 2 * * *' }
}
const attempts = {
  save: () => saveAutomationAction({ id: null, yaml: 'kind: Workflow' }),
  update: () => saveAutomationAction({ id: 'workflow', yaml: 'kind: Workflow' }),
  run: () => runOnMachineAction({ id: 'workflow', input: { target } }),
  'run of a draft': () => runOnMachineAction({ id: 'workflow', input: { target }, yaml: 'kind: Workflow' }),
  'new schedule': () => createAutomationTriggerAction(schedule),
  'new name of a schedule': () => updateAutomationTriggerAction({ id: 'trigger', input: { name: 'Other' } }),
  'resumed schedule': () => updateAutomationTriggerAction({ id: 'trigger', input: { enabled: true } }),
  'schedule moved to a device': () =>
    updateAutomationTriggerAction({ id: 'trigger', input: { targetDeviceId: 'app' } }),
  'run of a schedule': () => runAutomationTriggerAction('trigger')
}
const changes = [
  client.create,
  client.update,
  client.run,
  client.createTrigger,
  client.updateTrigger,
  client.runTrigger
]

beforeEach(() => {
  vi.resetAllMocks()
  workflowFor('docker', command)
  vi.mocked(client.listCommands, { partial: true, deep: true }).mockResolvedValue([
    { uses: 'container.exec', needs: ['exec'], requiredPermissions: ['automations:run'], administratorOnly: false },
    { uses: 'android.key', needs: ['android'], requiredPermissions: [], administratorOnly: false }
  ])
  const saved = { id: 'workflow', name: 'Nightly' }
  vi.mocked(client.create, { partial: true }).mockResolvedValue(saved)
  vi.mocked(client.update, { partial: true }).mockResolvedValue(saved)
  vi.mocked(client.remove, { partial: true }).mockResolvedValue(saved)
  const trigger = {
    id: 'trigger',
    name: 'Nightly',
    automationId: 'workflow',
    targetDeviceId: 'db',
    target: { kind: 'container', name: 'db' },
    profileMode: null,
    profileName: null,
    triggerConfig: { cronExpression: '0 2 * * *' }
  } as const
  for (const read of [client.getTrigger, client.createTrigger, client.updateTrigger, client.removeTrigger])
    vi.mocked(read, { partial: true, deep: true }).mockResolvedValue(trigger)
  for (const start of [client.run, client.runTrigger])
    vi.mocked(start, { partial: true }).mockResolvedValue({
      id: 'run',
      automationId: 'workflow',
      targetKind: 'container',
      targetDeviceId: 'db',
      targetContainerId: containerId
    })
})

describe.each([
  ['an account with every permission' as const, 'Only administrators can use workflows for Docker containers.'],
  ["an administrator's API token" as const, 'The administrator does not let API tokens use Docker containers.']
])('workflows for containers and %s', (account, message) => {
  beforeEach(() => {
    signIn(account)
  })

  it.each(Object.entries(attempts))('refuses a %s, whatever the steps do', async (_, attempt) => {
    for (const steps of [[command], []]) {
      workflowFor('docker', ...steps)
      await expect(attempt()).resolves.toMatchObject({ ok: false, error: { code: 'forbidden', message } })
    }
    for (const change of changes) expect(change).not.toHaveBeenCalled()
  })

  it('says so before it looks at the type of the workflow', async () => {
    workflowFor('android')
    for (const attempt of [attempts.run, attempts['new schedule'], attempts['run of a schedule']])
      await expect(attempt()).resolves.toMatchObject({ ok: false, error: { message } })
  })

  it('refuses to change a schedule whose workflow is of another type by now', async () => {
    workflowFor('android')
    await expect(attempts['resumed schedule']()).resolves.toMatchObject({ ok: false, error: { message } })
    expect(client.updateTrigger).not.toHaveBeenCalled()
  })

  it('still pauses and deletes', async () => {
    for (const change of [
      updateAutomationTriggerAction({ id: 'trigger', input: { enabled: false } }),
      deleteAutomationTriggerAction('trigger'),
      deleteAutomationAction('workflow')
    ])
      await expect(change).resolves.toMatchObject({ ok: true })
  })
})

it('offers the command step to administrators only, and never for a trial on a device', async () => {
  const uses = async (account: keyof typeof accounts) => {
    const user = signIn(account)
    return {
      commands: (await listPermittedAutomationCommands(user)).map(item => item.uses),
      draft: (await listCommandsFor(user, 'container')).map(item => item.uses),
      trial: (await listCommandsFor(user, 'device')).map(item => item.uses)
    }
  }
  await expect(uses('administrator')).resolves.toEqual({
    commands: ['container.exec', 'android.key'],
    draft: ['container.exec'],
    trial: ['android.key']
  })
  await expect(uses('an account with every permission')).resolves.toEqual({
    commands: ['android.key'],
    draft: [],
    trial: ['android.key']
  })
})

describe('workflows for containers and an administrator', () => {
  beforeEach(() => {
    signIn('administrator')
  })

  it('are saved, scheduled and run, and the activity log names the container', async () => {
    for (const [name, attempt] of Object.entries(attempts)) {
      if (name !== 'schedule moved to a device') await expect(attempt(), name).resolves.toMatchObject({ ok: true })
    }
    expect(client.run).toHaveBeenCalledWith('owner', 'workflow', { target })
    const container = {
      targetKind: 'container',
      targetDeviceId: 'db',
      targetName: 'db',
      targetContainerId: containerId
    }
    const details = vi.mocked(recordAuditEvent).mock.calls.map(([event]) => [event.action, event.details])
    expect(details).toContainEqual(['automation.run', { runId: 'run', ...container }])
    expect(details).toContainEqual(['automation.trigger.run', { runId: 'run', ...container }])
  })

  it.each([
    [runFailures.containerEngineAway, 409, 'containerEngineAway', 'upstream_unavailable'],
    [runFailures.containerProtected, 409, 'containerProtected', 'conflict'],
    [runFailures.containerLost, 404, 'containerLost', 'not_found']
  ])('say why the container cannot be used: %s', async (message, status, reason, code) => {
    const refusal = new OrchestratorRequestError(message, status, 'request', {
      code: status === 404 ? 'not_found' : 'conflict'
    })
    for (const change of [client.run, client.createTrigger, client.updateTrigger])
      vi.mocked(change).mockRejectedValue(refusal)
    for (const attempt of [attempts.run, attempts['new schedule'], attempts['resumed schedule']])
      await expect(attempt()).resolves.toMatchObject({
        ok: false,
        error: { code, status, message, messageKey: 'sharedUi.runFailure.reason', messageValues: { reason } }
      })
  })

  it('run on containers only', async () => {
    workflowFor('android')
    await expect(attempts.run()).resolves.toMatchObject({
      ok: false,
      error: { message: 'This workflow is for Android and cannot run on a Docker container.' }
    })
    workflowFor('docker', command)
    vi.mocked(orchestratorAppCatalogClient.getViewerRuntime).mockResolvedValue({
      ownerUserId: 'owner',
      deviceId: 'app',
      kind: 'managed',
      runtimeId: null
    })
    await expect(
      runAutomationFromEditorAction({ id: 'workflow', input: { targetDeviceId: 'app' } })
    ).resolves.toMatchObject({
      ok: false,
      error: { message: 'This workflow is for Docker containers and cannot run on a device.' }
    })
    expect(externalDeviceClient.get).not.toHaveBeenCalled()
    expect(client.run).not.toHaveBeenCalled()
  })
})
