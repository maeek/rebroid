import { expect, it, vi } from 'vitest'
import { recordAutomationAudit } from './action-helpers'
import { deleteWebhooksAction, setWebhooksEnabledAction } from './webhook-actions'
import { webhookClient } from './webhook-client'
import type { WebhookEndpoint } from '@/shared/contracts/webhooks'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('./action-helpers', () => ({
  requireAutomationUser: () => Promise.resolve({ ownerUserId: 'owner', permissions: {} }),
  recordAutomationAudit: vi.fn()
}))
vi.mock('./webhook-client', () => ({ webhookClient: { setEnabled: vi.fn(), remove: vi.fn() } }))

it('disables and deletes several webhooks, each with its own result and audit record', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  vi.mocked(webhookClient.setEnabled).mockImplementation((_, id) =>
    id === 'busy' ? Promise.reject(new Error('refused')) : Promise.resolve({ id } as WebhookEndpoint)
  )
  vi.mocked(webhookClient.remove).mockImplementation((_, id) => Promise.resolve({ id }))
  await expect(setWebhooksEnabledAction(['release', 'busy', 'old'], false)).resolves.toMatchObject({
    ok: true,
    data: [{ ok: true, data: { id: 'release' } }, { ok: false }, { ok: true, data: { id: 'old' } }]
  })
  expect(vi.mocked(webhookClient.setEnabled).mock.calls).toEqual([
    ['owner', 'release', false],
    ['owner', 'busy', false],
    ['owner', 'old', false]
  ])
  await expect(deleteWebhooksAction(['old'])).resolves.toMatchObject({ ok: true, data: [{ ok: true }] })
  await setWebhooksEnabledAction(['release'], true)
  expect(vi.mocked(recordAutomationAudit).mock.calls.map(([, action, id]) => [action, id])).toEqual([
    ['webhook.disable', 'release'],
    ['webhook.disable', 'old'],
    ['webhook.delete', 'old'],
    ['webhook.enable', 'release']
  ])
})
