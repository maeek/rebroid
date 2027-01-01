import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { readAccessRules } from '@/server/persistence/access-rules-repository'
import { defaultAccessRules } from '@/shared/model/settings/access-rules'
import { unlimitedOwnAssistants } from '@/shared/model/settings/own-assistant-limits'
import { orchestratorAutomationsClient } from './client'
import { addWebhookListenerAction, setWebhookEnabledAction, updateWebhookListenerAction } from './webhook-actions'
import { webhookClient } from './webhook-client'
import { readVisibleVirtualMachines } from './workflow-device-options'
import type { Automation } from '@/shared/contracts/automation'
import type { NewWebhookListener, WebhookEndpoint } from '@/shared/contracts/webhooks'
import type { PermissionId } from '@/shared/permissions/permissions'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/persistence/access-rules-repository', () => ({ readAccessRules: vi.fn() }))
vi.mock('@/server/persistence/own-assistant-limits-repository', () => ({
  readOwnAssistantLimits: () => unlimitedOwnAssistants
}))
vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('../applications/catalog-client', () => ({ orchestratorAppCatalogClient: { getViewerRuntime: vi.fn() } }))
vi.mock('./workflow-device-options', () => ({ readVisibleVirtualMachines: vi.fn() }))
vi.mock('./client', () => ({ orchestratorAutomationsClient: { get: vi.fn(), listCommands: vi.fn() } }))
vi.mock('./webhook-client', () => ({
  webhookClient: { get: vi.fn(), addListener: vi.fn(), updateListener: vi.fn(), setEnabled: vi.fn() }
}))

const target = { kind: 'virtual-machine', hostId: 'lab', uuid: 'a0000000-0000-4000-8000-000000000001' } as const
const saved = {
  id: 'webhook',
  listeners: [{ id: 'listener', workflowId: 'workflow', target, mappings: {} }]
} as unknown as WebhookEndpoint
const everything: PermissionId[] = [
  'automations:manage',
  'automations:run',
  'virtual-machines:view',
  'virtual-machines:start'
]

const signIn = (permissions: PermissionId[] = everything, more: object = {}) =>
  vi.mocked(getCurrentUserContext).mockResolvedValue({
    ownerUserId: 'owner',
    isPlatformAdmin: false,
    permissions: Object.fromEntries(permissions.map(permission => [permission, true])),
    ...more
  } as Awaited<ReturnType<typeof getCurrentUserContext>>)
const add = (fields: Partial<NewWebhookListener> = {}) =>
  addWebhookListenerAction({
    id: 'webhook',
    listener: {
      workflowId: 'workflow',
      workflowRevision: 0,
      target,
      mappings: {},
      ...fields
    }
  })
const edit = { revision: 1, workflowRevision: 0 }

beforeEach(() => {
  vi.resetAllMocks()
  signIn()
  vi.mocked(readAccessRules).mockReturnValue({
    ...defaultAccessRules,
    assistantRules: { ...defaultAccessRules.assistantRules, 'vm.delete': false }
  })
  vi.mocked(orchestratorAutomationsClient.get).mockResolvedValue({
    definition: {
      spec: {
        inputs: [{ key: 'machine', type: 'virtual-machine', required: true }],
        steps: [{ id: 'start', uses: 'machine.start', with: {} }]
      }
    }
  } as unknown as Automation)
  vi.mocked(orchestratorAutomationsClient.listCommands).mockResolvedValue([
    { uses: 'machine.start', needs: ['start'], requiredPermissions: ['automations:run'] }
  ] as never)
  vi.mocked(readVisibleVirtualMachines).mockResolvedValue({
    machines: [{ hostId: 'lab', uuid: target.uuid, name: 'build', annotation: null }]
  } as never)
  for (const method of ['get', 'addListener', 'updateListener', 'setEnabled'] as const)
    vi.mocked(webhookClient[method]).mockResolvedValue(saved)
})

describe('the machine of a webhook listener', () => {
  it.each<[string, PermissionId]>([
    ['run workflows', 'automations:run'],
    ['see virtual machines', 'virtual-machines:view'],
    ['use a step', 'virtual-machines:start']
  ])('refuses an account that may not %s, for a new machine and for another one', async (_, missing) => {
    signIn(everything.filter(permission => permission !== missing))
    await expect(add()).resolves.toMatchObject({ ok: false, error: { code: 'forbidden' } })
    await expect(
      updateWebhookListenerAction({ id: 'webhook', listenerId: 'listener', listener: { ...edit, target } })
    ).resolves.toMatchObject({
      ok: false,
      error: { code: 'forbidden' }
    })
    expect(webhookClient.addListener).not.toHaveBeenCalled()
    expect(webhookClient.updateListener).not.toHaveBeenCalled()
  })

  // A delivery has the rights of the account, and asks for no scope and no rule for assistants.
  it.each([
    ['a token', { tokenId: 'token', scopes: ['workflows:write', 'virtual-machines:control'] }],
    ['a workflow of an assistant', { assistant: true }]
  ])('lets %s turn a webhook on only with what its workflows do', async (_, caller) => {
    signIn([...everything, 'virtual-machines:delete'], caller)
    vi.mocked(orchestratorAutomationsClient.get).mockResolvedValue({
      definition: {
        spec: {
          inputs: [{ key: 'machine', type: 'virtual-machine', required: true }],
          steps: [{ id: 'gone', uses: 'rebroid.vm.delete', with: { machine: target, disks: 'own' } }]
        }
      }
    } as unknown as Automation)
    await expect(setWebhookEnabledAction({ id: 'webhook', enabled: true })).resolves.toMatchObject({ ok: false })
    await expect(setWebhookEnabledAction({ id: 'webhook', enabled: false })).resolves.toMatchObject({ ok: true })
    signIn()
    await expect(setWebhookEnabledAction({ id: 'webhook', enabled: true })).resolves.toMatchObject({ ok: true })
  })
})
