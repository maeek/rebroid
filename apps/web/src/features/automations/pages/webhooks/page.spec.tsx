import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { setWebhooksEnabledAction } from '@/server/orchestrator/automations/webhook-actions'
import { WebhooksPage } from './page'

const { push, refresh } = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }))
vi.mock('next/navigation', async importOriginal => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  usePathname: () => '/',
  useRouter: () => ({ push, refresh })
}))
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))
vi.mock('@/server/orchestrator/automations/webhook-actions', () => ({
  createWebhookAction: vi.fn(),
  deleteWebhookAction: vi.fn(),
  deleteWebhooksAction: vi.fn(),
  renameWebhookAction: vi.fn(),
  setWebhookEnabledAction: vi.fn(),
  setWebhooksEnabledAction: vi.fn()
}))

const summary = (id: string, name: string, enabled: boolean) => ({
  id,
  name,
  enabled,
  expiresAt: null,
  lastTriggeredAt: null,
  listenerCount: 0
})
const selectRow = (name: string) =>
  fireEvent.click(
    within(screen.getByRole('row', { name: `Open ${name}` })).getByRole('checkbox', { name: 'Select row' })
  )
const isRowSelected = (name: string) =>
  within(screen.getByRole('row', { name: `Open ${name}` }))
    .getByRole('checkbox', { name: 'Select row' })
    .getAttribute('aria-checked') === 'true'
const selectionBar = () => screen.getByRole('group', { name: 'Selection actions' })

it('keeps the webhooks of a lost request selected and rereads the page', async () => {
  vi.mocked(setWebhooksEnabledAction).mockRejectedValueOnce(new Error('Offline'))
  refresh.mockClear()
  render(
    <WebhooksPage
      enabled
      endpoints={[summary('old', 'Old', false)]}
    />
  )
  selectRow('Old')
  fireEvent.click(within(selectionBar()).getByRole('button', { name: 'Enable' }))
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce())
  expect(isRowSelected('Old')).toBe(true)
})
