import { beforeEach, describe, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { orchestratorAutomationsClient } from './client'
import { addWebhookListenerAction, setWebhookEnabledAction, updateWebhookListenerAction } from './webhook-actions'
import { webhookClient } from './webhook-client'
import { readVisibleVirtualMachines } from './workflow-device-options'
import type { Automation } from '@/shared/contracts/automation'
import type { NewWebhookListener, WebhookEndpoint } from '@/shared/contracts/webhooks'
import type { PermissionId } from '@/shared/permissions/permissions'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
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
  listeners: [{ id: 'listener', workflowId: 'workflow', target }]
} as unknown as WebhookEndpoint
const everything: PermissionId[] = [
  'automations:manage',
  'automations:run',
  'virtual-machines:view',
  'virtual-machines:start'
]

const signIn = (permissions: PermissionId[] = everything) =>
  vi.mocked(getCurrentUserContext).mockResolvedValue({
    ownerUserId: 'owner',
    isPlatformAdmin: false,
    permissions: Object.fromEntries(permissions.map(permission => [permission, true]))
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
  it('saves a virtual machine and names it in the activity log', async () => {
    await expect(add()).resolves.toMatchObject({ ok: true })
    expect(webhookClient.addListener).toHaveBeenCalledWith('owner', 'webhook', expect.objectContaining({ target }))
    expect(recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'webhook.listener.add',
        details: expect.objectContaining({
          workflowId: 'workflow',
          targetKind: 'virtual-machine',
          targetHostId: 'lab',
          targetDeviceId: target.uuid
        }) as unknown
      })
    )
  })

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

  it('refuses a container', async () => {
    const container = { kind: 'container', name: 'web' } as const
    await expect(add({ target: container })).resolves.toMatchObject({ ok: false, error: { code: 'validation' } })
    expect(webhookClient.addListener).not.toHaveBeenCalled()
  })

  it.each<Partial<NewWebhookListener>>([
    { target: undefined },
    { targetDeviceId: 'phone' },
    { startPolicy: 'start-if-needed' },
    { profileMode: 'temporary' },
    { target: { kind: 'device', id: 'phone' } }
  ])('refuses a request with %j before anything is read', async fields => {
    await expect(add(fields)).resolves.toMatchObject({ ok: false, error: { code: 'validation' } })
    expect(orchestratorAutomationsClient.get).not.toHaveBeenCalled()
  })

  it('leaves the machine alone when an edit names none, and does not know a listener that is gone', async () => {
    signIn(['automations:manage'])
    const change = { ...edit, mappings: {} }
    await expect(
      updateWebhookListenerAction({ id: 'webhook', listenerId: 'listener', listener: change })
    ).resolves.toMatchObject({ ok: true })
    expect(webhookClient.updateListener).toHaveBeenCalledWith('owner', 'webhook', 'listener', change)
    await expect(
      updateWebhookListenerAction({ id: 'webhook', listenerId: 'other', listener: change })
    ).resolves.toMatchObject({
      ok: false,
      error: { code: 'not_found' }
    })
    expect(webhookClient.updateListener).toHaveBeenCalledTimes(1)
  })

  it('asks a person who enables a webhook for nothing about its machines', async () => {
    signIn(['automations:manage'])
    await expect(setWebhookEnabledAction({ id: 'webhook', enabled: true })).resolves.toMatchObject({ ok: true })
    expect(webhookClient.get).not.toHaveBeenCalled()
  })
})
