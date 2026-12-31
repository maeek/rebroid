import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import {
  deleteWebhooksAction,
  renameWebhookAction,
  setWebhooksEnabledAction
} from '@/server/orchestrator/automations/webhook-actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { filterGridByText } from '@/shared/testing/filter-grid-by-text'
import { renderWithLocale } from '@/test/i18n'
import { WebhooksPage, WebhooksPageSkeleton } from './page'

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

it('opens the selected endpoint and searches the inventory without losing its rows', async () => {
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

  await filterGridByText('absent')
  expect(screen.getByRole('heading', { name: 'No matching results' })).toBeVisible()
  fireEvent.click(within(screen.getByRole('status')).getByRole('button', { name: 'Clear search' }))
  const upload = screen.getByRole('row', { name: 'Open Upload' })
  expect(upload).toHaveTextContent('Expired')
  expect(within(upload).getByText('3')).toBeVisible()
  expect(within(upload).getByRole('time')).toHaveAttribute('datetime', '2026-03-19T13:00:00Z')
  await filterGridByText('expired')
  expect(screen.queryByRole('row', { name: 'Open Release' })).toBeNull()
  expect(screen.getByRole('row', { name: 'Open Upload' })).toBeVisible()
})

it('shows the empty inventory only after loading and respects the workflow feature state', () => {
  const { rerender } = render(<WebhooksPageSkeleton />)
  expect(screen.queryByRole('heading', { name: 'No webhooks yet' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Filters' })).toBeDisabled()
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
  expect(renameWebhookAction).toHaveBeenCalledWith({ id: 'public-id', name: 'Production' })
  await waitFor(() => expect(trigger).toHaveFocus())
})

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

it('disables and deletes the selected webhooks together and keeps the failures selected', async () => {
  vi.mocked(setWebhooksEnabledAction).mockImplementation(async ids =>
    actionOk(
      ids.map(id =>
        id === 'deploy'
          ? actionError({ message: 'Webhook is busy' })
          : actionOk({ ...summary(id, 'Release', false), allowedMethods: ['POST' as const], listeners: [] })
      )
    )
  )
  vi.mocked(deleteWebhooksAction).mockImplementation(async ids => actionOk(ids.map(id => actionOk({ id }))))
  refresh.mockClear()
  render(
    <WebhooksPage
      enabled
      endpoints={[summary('release', 'Release', true), summary('deploy', 'Deploy', true), summary('old', 'Old', false)]}
    />
  )
  const select = selectRow
  const isSelected = isRowSelected
  select('Release')
  select('Deploy')
  const bar = screen.getByRole('group', { name: 'Selection actions' })
  expect(bar).toHaveTextContent('2 selected')
  expect(within(bar).getByRole('button', { name: 'Enable' })).toBeDisabled()

  fireEvent.contextMenu(screen.getByRole('row', { name: 'Open Deploy' }))
  expect(await screen.findByRole('menuitem', { name: 'Delete selected (2)' })).toBeVisible()
  expect(screen.getByRole('menuitem', { name: 'Enable selected (2)' })).toHaveAttribute('data-disabled')
  fireEvent.click(screen.getByRole('menuitem', { name: 'Disable selected (2)' }))
  const disableDialog = await screen.findByRole('dialog', { name: 'Disable 2 webhooks?' })
  expect(disableDialog).toHaveTextContent('The selected webhooks will stop accepting deliveries for all listeners.')
  expect(setWebhooksEnabledAction).not.toHaveBeenCalled()
  fireEvent.click(within(disableDialog).getByRole('button', { name: 'Disable 2 webhooks' }))

  await waitFor(() => expect(isSelected('Release')).toBe(false))
  expect(setWebhooksEnabledAction).toHaveBeenCalledExactlyOnceWith(['release', 'deploy'], false)
  expect(toast).toHaveBeenCalledWith(
    expect.objectContaining({ title: 'Some webhooks could not be updated', variant: 'danger' })
  )
  expect(isSelected('Deploy')).toBe(true)

  select('Old')
  fireEvent.click(
    within(screen.getByRole('group', { name: 'Selection actions' })).getByRole('button', { name: 'Delete' })
  )
  const dialog = await screen.findByRole('dialog', { name: 'Delete 2 webhooks?' })
  expect(deleteWebhooksAction).not.toHaveBeenCalled()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete 2 webhooks' }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Delete 2 webhooks?' })).toBeNull())
  expect(deleteWebhooksAction).toHaveBeenCalledExactlyOnceWith(['deploy', 'old'])
  expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Selected webhooks deleted' }))
  expect(isSelected('Deploy')).toBe(false)
  expect(isSelected('Old')).toBe(false)
  // The changes that worked refresh the page themselves.
  expect(refresh).not.toHaveBeenCalled()
})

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

it('acts only on the selected webhooks that the search still shows', async () => {
  vi.mocked(deleteWebhooksAction)
    .mockReset()
    .mockResolvedValue(actionOk([actionOk({ id: 'release' })]))
  render(
    <WebhooksPage
      enabled
      endpoints={[summary('release', 'Release', true), summary('deploy', 'Deploy', true)]}
    />
  )
  selectRow('Release')
  selectRow('Deploy')
  expect(selectionBar()).toHaveTextContent('2 selected')

  await filterGridByText('release')
  expect(screen.queryByRole('row', { name: 'Open Deploy' })).toBeNull()
  expect(selectionBar()).toHaveTextContent('1 selected')
  fireEvent.click(within(selectionBar()).getByRole('button', { name: 'Delete' }))
  const dialog = await screen.findByRole('dialog', { name: 'Delete 1 webhook?' })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete 1 webhook' }))

  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(deleteWebhooksAction).toHaveBeenCalledExactlyOnceWith(['release'])

  // The hidden row left the selection and does not come back selected when the search clears.
  await filterGridByText('')
  expect(isRowSelected('Deploy')).toBe(false)
})

it('confirms bulk Disable, keeps bulk Enable immediate and locks row actions while a bulk action runs', async () => {
  let finishEnable: () => void = () => undefined
  vi.mocked(setWebhooksEnabledAction)
    .mockReset()
    .mockImplementation(
      () =>
        new Promise(resolve => {
          const old = { ...summary('old', 'Old', true), allowedMethods: ['POST' as const], listeners: [] }
          finishEnable = () => resolve(actionOk([actionOk(old)]))
        })
    )
  render(
    <WebhooksPage
      enabled
      endpoints={[summary('release', 'Release', true), summary('old', 'Old', false)]}
    />
  )
  selectRow('Release')
  fireEvent.click(within(selectionBar()).getByRole('button', { name: 'Disable' }))
  const dialog = await screen.findByRole('dialog', { name: 'Disable 1 webhook?' })
  expect(setWebhooksEnabledAction).not.toHaveBeenCalled()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

  selectRow('Release')
  selectRow('Old')
  fireEvent.click(within(selectionBar()).getByRole('button', { name: 'Enable' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(setWebhooksEnabledAction).toHaveBeenCalledExactlyOnceWith(['old'], true)

  fireEvent.contextMenu(screen.getByRole('row', { name: 'Open Release' }))
  expect(await screen.findByRole('menuitem', { name: 'Disable webhook' })).toHaveAttribute('data-disabled')
  expect(screen.getByRole('menuitem', { name: 'Delete webhook' })).toHaveAttribute('data-disabled')
  finishEnable()
  await waitFor(() =>
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Selected webhooks enabled' }))
  )
})

it('closes the bulk confirmation when every selected webhook disappears', async () => {
  const endpoints = [summary('release', 'Release', true), summary('deploy', 'Deploy', true)]
  const { rerender } = render(
    <WebhooksPage
      enabled
      endpoints={endpoints}
    />
  )
  selectRow('Release')
  fireEvent.click(within(selectionBar()).getByRole('button', { name: 'Delete' }))
  expect(await screen.findByRole('dialog', { name: 'Delete 1 webhook?' })).toBeVisible()

  rerender(
    <WebhooksPage
      enabled
      endpoints={[endpoints[1]]}
    />
  )
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(selectionBar()).not.toHaveTextContent('selected')
  expect(isRowSelected('Deploy')).toBe(false)

  // The dialog does not return when a new selection appears.
  selectRow('Deploy')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(deleteWebhooksAction).not.toHaveBeenCalled()
})

it('shows webhook states and bulk counts in Polish', async () => {
  renderWithLocale(
    <WebhooksPage
      enabled
      endpoints={[
        summary('release', 'Release', true),
        summary('deploy', 'Deploy', true),
        summary('old', 'Old', false),
        summary('nightly', 'Nightly', false),
        summary('beta', 'Beta', false)
      ]}
    />,
    'pl'
  )
  const row = (name: string) => screen.getByRole('row', { name: `Otwórz ${name}` })
  expect(row('Release')).toHaveTextContent('Włączony')
  expect(row('Old')).toHaveTextContent('Wyłączony')
  const select = (name: string) => fireEvent.click(within(row(name)).getAllByRole('checkbox')[0])

  select('Release')
  select('Deploy')
  fireEvent.click(screen.getByRole('button', { name: 'Usuń' }))
  const dialog = await screen.findByRole('dialog', { name: 'Usunąć 2 webhooki?' })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Anuluj' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

  select('Old')
  select('Nightly')
  select('Beta')
  fireEvent.click(screen.getByRole('button', { name: 'Usuń' }))
  expect(await screen.findByRole('dialog', { name: 'Usunąć 5 webhooków?' })).toBeVisible()
})
