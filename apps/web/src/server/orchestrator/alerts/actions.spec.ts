import { beforeEach, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import {
  deleteAlertDestinationAction,
  saveAlertDestinationAction,
  saveAlertRulesAction,
  testAlertDestinationAction
} from './actions'
import { orchestratorAlertsClient as client } from './client'
import type { AlertDestination } from '@/shared/contracts/alerts'

vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/auth/authorization', () => ({
  requireAdmin: vi.fn(async () => ({ id: 'admin-1', username: 'admin' }))
}))
vi.mock('./client', () => ({
  orchestratorAlertsClient: {
    saveRules: vi.fn(),
    destinations: vi.fn(),
    createDestination: vi.fn(),
    updateDestination: vi.fn(),
    removeDestination: vi.fn(),
    testDestination: vi.fn()
  }
}))

const id = 'a0000000-0000-4000-8000-000000000001'
const phone: AlertDestination = {
  id,
  name: 'My phone',
  type: 'ntfy',
  enabled: true,
  openToAll: false,
  server: 'ntfy.example.com',
  lastSentAt: null,
  problem: null,
  createdAt: '2026-12-29T10:00:00.000Z'
}
const target = {
  type: 'ntfy',
  server: 'https://ntfy.example.com',
  topic: 'hidden-topic',
  token: 'hidden-token'
} as const
const audited = () => vi.mocked(recordAuditEvent).mock.calls.map(([event]) => event)

beforeEach(() => {
  vi.mocked(client.createDestination).mockResolvedValue(phone)
  vi.mocked(client.updateDestination).mockResolvedValue(phone)
  vi.mocked(client.destinations).mockResolvedValue({ destinations: [phone] })
})

it('adds a destination and keeps its address out of the audit log', async () => {
  const result = await saveAlertDestinationAction({ id: null, name: 'My phone', enabled: true, target })
  expect(result).toMatchObject({ ok: true, data: phone })
  expect(client.createDestination).toHaveBeenCalledWith({ name: 'My phone', enabled: true, target })
  expect(audited()).toMatchObject([
    { action: 'settings.alert_destination.create', resourceLabel: 'My phone', details: { type: 'ntfy', enabled: true } }
  ])
  expect(JSON.stringify(audited())).not.toContain('hidden')
})

it('changes one without its address, and says in the log whether that was changed', async () => {
  await saveAlertDestinationAction({ id, name: 'My phone', enabled: false })
  expect(client.updateDestination).toHaveBeenCalledWith(id, { name: 'My phone', enabled: false })
  expect(audited()).toMatchObject([{ details: { addressChanged: false } }])
})

it('refuses an address or a rule out of bounds before it reaches the orchestrator', async () => {
  const refused = await saveAlertDestinationAction({
    id: null,
    name: 'My chat',
    enabled: true,
    target: { type: 'discord', url: 'http://discord.example.com' }
  })
  expect(refused).toMatchObject({ ok: false, error: { code: 'validation' } })
  expect(client.createDestination).not.toHaveBeenCalled()
  const rules = await saveAlertRulesAction([{ kind: 'host.cpu', enabled: true, limit: 200, minutes: 10 }])
  expect(rules).toMatchObject({ ok: false, error: { code: 'validation' } })
  expect(client.saveRules).not.toHaveBeenCalled()
})

it('reports a test message that did not arrive as a result', async () => {
  const problem = { code: 'refused', status: 403 } as const
  vi.mocked(client.testDestination).mockResolvedValue({ ...phone, problem })
  expect(await testAlertDestinationAction(id)).toMatchObject({ ok: true, data: { problem } })
  expect(audited()).toMatchObject([{ action: 'settings.alert_destination.test', details: { arrived: false } }])
})

it('removes only a destination that exists', async () => {
  expect(await deleteAlertDestinationAction(id)).toMatchObject({ ok: true })
  expect(audited()).toMatchObject([{ action: 'settings.alert_destination.delete', resourceLabel: 'My phone' }])
  const missing = await deleteAlertDestinationAction('a0000000-0000-4000-8000-000000000002')
  expect(missing).toMatchObject({ ok: false, error: { code: 'not_found' } })
  expect(client.removeDestination).toHaveBeenCalledOnce()
})
