import { runFailures } from '@rebroid/core/automation/run-failures'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { allPermissionIds } from '@/shared/permissions/permissions'
import { OrchestratorRequestError } from '../request'
import { listPermittedAutomationCommands, listCommandsFor } from './action-helpers'
import { saveAutomationAction } from './automation-management-actions'
import { runOnMachineAction } from './automation-run-actions'
import {
  createAutomationTriggerAction,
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
})
