import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { renameWebhookAction } from '@/server/orchestrator/automations/webhook-actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { WebhooksPage, WebhooksPageSkeleton } from './page'

const { push } = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }))
vi.mock('@/server/orchestrator/automations/webhook-actions', () => ({
  createWebhookAction: vi.fn(),
  renameWebhookAction: vi.fn()
}))

it('opens the selected endpoint and searches the inventory without losing its rows', () => {
  render(
    <WebhooksPage
      enabled
      endpoints={[
        { id: 'release', name: 'Release', enabled: false, expiresAt: null, lastTriggeredAt: null, listenerCount: 0 },
        {
          id: 'upload',
          name: 'Upload',
          enabled: true,
          expiresAt: '2021-01-01T00:00:00Z',
          lastTriggeredAt: '2026-03-19T13:00:00Z',
          listenerCount: 3
        }
      ]}
    />
  )
  const release = screen.getByRole('row', { name: 'Open Release' })
  expect(within(release).getByRole('link', { name: 'Release' })).toHaveAttribute(
    'href',
    '/automations/webhooks/release'
  )
  expect(release).toHaveTextContent('Disabled')
  expect(release).toHaveTextContent('No recorded delivery')
  fireEvent.keyDown(release, { key: 'Enter' })
  expect(push).toHaveBeenCalledWith('/automations/webhooks/release')

  const search = screen.getByRole('searchbox', { name: 'Search webhooks' })
  fireEvent.change(search, { target: { value: 'absent' } })
  fireEvent.keyDown(search, { key: 'Enter' })
  expect(screen.getByRole('heading', { name: 'No matching results' })).toBeVisible()
  fireEvent.click(within(screen.getByRole('status')).getByRole('button', { name: 'Clear search' }))
  const upload = screen.getByRole('row', { name: 'Open Upload' })
  expect(upload).toHaveTextContent('Expired')
  expect(within(upload).getByText('3')).toBeVisible()
  expect(within(upload).getByRole('time')).toHaveAttribute('datetime', '2026-03-19T13:00:00Z')
  fireEvent.change(search, { target: { value: 'expired' } })
  fireEvent.keyDown(search, { key: 'Enter' })
  expect(screen.queryByRole('row', { name: 'Open Release' })).toBeNull()
  expect(screen.getByRole('row', { name: 'Open Upload' })).toBeVisible()
})

it('shows the empty inventory only after loading and respects the workflow feature state', () => {
  const { rerender } = render(<WebhooksPageSkeleton />)
  expect(screen.queryByRole('heading', { name: 'No webhooks yet' })).toBeNull()
  expect(screen.getByRole('searchbox', { name: 'Search webhooks' })).toBeDisabled()
  rerender(
    <WebhooksPage
      endpoints={[]}
      enabled={false}
    />
  )
  expect(screen.getByRole('heading', { level: 2, name: 'No webhooks yet' })).toBeVisible()
  expect(screen.getByText('Workflows are disabled.')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Create webhook' })).toBeDisabled()
})

it('exposes endpoint actions from the row and its action button', async () => {
  render(
    <WebhooksPage
      enabled
      endpoints={[
        { id: 'one', name: 'Release', enabled: true, expiresAt: null, lastTriggeredAt: null, listenerCount: 1 }
      ]}
    />
  )
  const row = screen.getByRole('row', { name: 'Open Release' })
  const trigger = within(row).getByRole('button', { name: 'Open row actions' })
  fireEvent.contextMenu(row)
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Open editor' }))
  expect(push).toHaveBeenCalledWith('/automations/webhooks/one')
  fireEvent.click(trigger)
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete webhook' }))
  const dialog = await screen.findByRole('dialog', { name: 'Delete webhook?' })
  expect(dialog).toHaveTextContent('Release')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  await waitFor(() => expect(trigger).toHaveFocus())
})
it('renames from the inventory menu, preserves the draft on failure, and restores trigger focus', async () => {
  const endpoint = {
    id: 'public-id',
    name: 'Release',
    enabled: true,
    expiresAt: null,
    allowedMethods: ['POST' as const],
    listeners: [],
    listenerCount: 0,
    lastTriggeredAt: null
  }
  vi.mocked(renameWebhookAction)
    .mockResolvedValueOnce(actionError({ message: 'Name unavailable' }))
    .mockResolvedValueOnce(actionOk(endpoint))
  render(
    <WebhooksPage
      endpoints={[endpoint]}
      enabled
    />
  )
  const trigger = screen.getByRole('button', { name: 'Open row actions' })
  fireEvent.click(trigger)
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Rename webhook' }))
  const dialog = await screen.findByRole('dialog', { name: 'Rename webhook' })
  const name = within(dialog).getByRole('textbox', { name: /Name/ })
  expect(name).toHaveValue('Release')
  fireEvent.change(name, { target: { value: ' Production ' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save name' }))
  expect(await within(dialog).findByRole('alert')).toHaveTextContent('Name unavailable')
  expect(name).toHaveValue(' Production ')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save name' }))
  expect(renameWebhookAction).toHaveBeenCalledWith('public-id', 'Production')
  await waitFor(() => expect(trigger).toHaveFocus())
})
