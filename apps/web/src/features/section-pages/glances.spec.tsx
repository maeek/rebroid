import type { ReactElement } from 'react'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { requireAdmin } from '@/server/auth/authorization'
import { readOpenAlerts } from '@/server/orchestrator/alerts/reads'
import { readHosts, readStoragePools } from '@/server/orchestrator/virtual-machines/reads'
import { appendAuditEvent } from '@/server/persistence/audit-repository'
import { resetDatabaseForTests } from '@/server/persistence/database'
import { sectionGlances } from './glances'

vi.mock('next-intl/server', async () => {
  const { createTranslator } = await import('next-intl')
  const messages = await import('@/i18n/messages/en')
  return {
    getTranslations: async (namespace: 'sectionGlances') => createTranslator({ locale: 'en', messages, namespace })
  }
})
vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn(), getCurrentUser: vi.fn() }))
vi.mock('@/server/orchestrator/alerts/reads', () => ({ readOpenAlerts: vi.fn() }))
vi.mock('@/server/orchestrator/virtual-machines/reads', () => ({
  readHosts: vi.fn(),
  readMachines: vi.fn(),
  readNetworks: vi.fn(),
  readStoragePools: vi.fn()
}))

type Slot = ReactElement<Record<string, unknown>, (props: Record<string, unknown>) => Promise<ReactElement>>

/** What the server streams into the row of a page once its read is done. */
const show = async (page: string) => {
  const boundary = sectionGlances([page])[page] as ReactElement<{ children: Slot }>
  const { children: slot } = boundary.props
  return render(await slot.type(slot.props))
}

const alertsPage = '/admin/system/alerts'
const poolsPage = '/admin/virtual-machines/storage-pools'

beforeEach(() => {
  vi.mocked(requireAdmin).mockResolvedValue({ id: 'admin' } as Awaited<ReturnType<typeof requireAdmin>>)
})

it('gives a glance only to the pages that have one', () => {
  expect(Object.keys(sectionGlances([alertsPage, '/admin/system/logs']))).toEqual([alertsPage])
})

it('counts the open alerts', async () => {
  vi.mocked(readOpenAlerts).mockResolvedValue({ open: [{}, {}] } as Awaited<ReturnType<typeof readOpenAlerts>>)
  await show(alertsPage)
  expect(screen.getByText('2 open alerts')).toBeVisible()
})

it('says nothing when no alert is open', async () => {
  vi.mocked(readOpenAlerts).mockResolvedValue({ open: [] } as unknown as Awaited<ReturnType<typeof readOpenAlerts>>)
  const { container } = await show(alertsPage)
  expect(container).toBeEmptyDOMElement()
})

it('leaves the place of a glance empty when its read fails', async () => {
  vi.mocked(readOpenAlerts).mockRejectedValue(new Error('Orchestrator is away'))
  const { container } = await show(alertsPage)
  expect(container).toBeEmptyDOMElement()
})

it('counts the events of the last day from the audit log', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'rebroid-glances-'))
  vi.stubEnv('WEB_DATABASE_PATH', join(dir, 'web.sqlite'))
  try {
    const event = { category: 'auth', action: 'auth.login' } as const
    appendAuditEvent(event)
    appendAuditEvent({ ...event, outcome: 'failure' })
    appendAuditEvent({ ...event, occurredAt: new Date(Date.now() - 25 * 60 * 60_000).toISOString() })
    await show('/admin/security/audit-log')
    expect(screen.getByText('2 events in 24 hours')).toBeVisible()
    expect(screen.getByText('1 failed')).toBeVisible()
  } finally {
    resetDatabaseForTests()
    vi.unstubAllEnvs()
    await rm(dir, { recursive: true, force: true })
  }
})

it('reads nothing for an account that is not an administrator', async () => {
  vi.mocked(requireAdmin).mockRejectedValue(new Error('Refused'))
  await expect(show(alertsPage)).rejects.toThrow('Refused')
  expect(readOpenAlerts).not.toHaveBeenCalled()
})

it('shows the fullest storage pool, and leaves out agents that are turned off', async () => {
  vi.mocked(readHosts).mockResolvedValue([
    { id: 'on', state: { state: 'connected' } },
    { id: 'off', state: { state: 'disabled' } }
  ] as Awaited<ReturnType<typeof readHosts>>)
  vi.mocked(readStoragePools).mockResolvedValue({
    host: { state: 'connected' },
    pools: [
      { name: 'roomy', state: 'running', availableBytes: 90, capacityBytes: 100 },
      { name: 'images', state: 'running', availableBytes: 40, capacityBytes: 100 }
    ]
  } as Awaited<ReturnType<typeof readStoragePools>>)
  await show(poolsPage)
  expect(screen.getByText('images')).toBeVisible()
  expect(screen.getByText('60%')).toBeVisible()
  expect(readStoragePools).toHaveBeenCalledExactlyOnceWith('on')
})
