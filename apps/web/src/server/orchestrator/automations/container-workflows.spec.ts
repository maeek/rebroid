import { beforeEach, expect, it, vi } from 'vitest'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { allPermissionIds } from '@/shared/permissions/permissions'
import { listPermittedAutomationCommands, listCommandsFor } from './action-helpers'
import { orchestratorAutomationsClient as client } from './client'
import type { ApiTokenScope } from '@/shared/contracts/api-token'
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
