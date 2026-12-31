import type { ReactElement } from 'react'
import { render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { requireAdmin } from '@/server/auth/authorization'
import { readHosts, readStoragePools } from '@/server/orchestrator/virtual-machines/reads'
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

const poolsPage = '/admin/virtual-machines/storage-pools'

beforeEach(() => {
  vi.mocked(requireAdmin).mockResolvedValue({ id: 'admin' } as Awaited<ReturnType<typeof requireAdmin>>)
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
