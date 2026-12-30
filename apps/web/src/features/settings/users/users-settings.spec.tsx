import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import { deleteUsersAction, setUsersDisabledAction } from '@/server/users/actions/bulk-account-actions'
import { revokeAccountSessionsAction } from '@/server/users/actions/revoke-account-sessions-action'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { previewUsers } from './users-preview-data'
import { UsersSettings } from './users-settings'
import type { ActionResult } from '@/shared/actions/action-result'
import type { PublicUser } from '@/shared/contracts/auth-user'

const mocks = vi.hoisted(() => ({ refresh: vi.fn() }))
vi.mock('next/navigation', async importOriginal => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh: mocks.refresh }),
  useSearchParams: () => new URLSearchParams()
}))
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))
vi.mock('@/server/users/actions/bulk-account-actions', () => ({
  setUsersDisabledAction: vi.fn(),
  deleteUsersAction: vi.fn()
}))
vi.mock('@/server/users/actions/revoke-account-sessions-action', () => ({ revokeAccountSessionsAction: vi.fn() }))
vi.mock('@/server/users/actions/delete-user-action', () => ({ deleteUserAction: vi.fn() }))
vi.mock('./components/create-user-dialog', () => ({ CreateUserDialog: () => null }))

const renderUsers = (users = previewUsers) =>
  render(
    <UsersSettings
      initialUsers={users}
      initialGroups={[]}
      newUserPolicy={{
        passwordMinimumLength: 8,
        defaultGroupIds: ['users'],
        passwordChangeRequired: true,
        defaultLocale: 'en'
      }}
    />
  )
const openActions = (name: string) => {
  const row = screen.getByRole('row', { name: new RegExp(name) })
  fireEvent.click(within(row).getByRole('button', { name: 'Open row actions' }))
}

beforeEach(() => {
  vi.resetAllMocks()
})

it('sorts ordered group labels, falls back to missing IDs and keeps user-ID ties in both directions', () => {
  const memberships: [string, string[]][] = [
    ['e', ['left', 'right']],
    ['d', ['Middle']],
    ['c', ['right', 'left']],
    ['b', ['left', 'right']],
    ['a', []]
  ]
  const users = memberships.map(([id, groupIds]) => ({ ...previewUsers[0], id, groupIds }))
  const group = (id: string, name: string) => ({
    id,
    name,
    permissions: {},
    description: '',
    quotas: previewUsers[0].effectiveQuotas,
    createdAt: '',
    updatedAt: ''
  })
  const view = (right: string) => (
    <UsersSettings
      initialUsers={users}
      initialGroups={[group('left', 'Alpha'), group('right', right)]}
      newUserPolicy={{
        passwordMinimumLength: 8,
        defaultGroupIds: ['users'],
        passwordChangeRequired: true,
        defaultLocale: 'en'
      }}
    />
  )
  const order = () =>
    screen
      .getAllByRole('link')
      .map(link => link.getAttribute('href'))
      .filter(href => href?.startsWith('/admin/security/users/'))
      .map(href => href?.split('/').at(-1))
  const { rerender } = render(view('Zeta'))
  const header = screen.getByRole('button', { name: 'Groups' })
  fireEvent.click(header)
  expect(order()).toEqual(['a', 'b', 'e', 'd', 'c'])
  fireEvent.click(header)
  expect(order()).toEqual(['c', 'd', 'b', 'e', 'a'])
  rerender(view('Aardvark'))
  expect(order()).toEqual(['d', 'b', 'e', 'c', 'a'])
})

describe('Users account access actions', () => {
  it('shows a read-only status and lets users cancel an explicitly named disable action', async () => {
    renderUsers()
    fireEvent.click(screen.getByText('Active', { exact: true }))
    expect(screen.queryByRole('button', { name: 'Active' })).toBeNull()
    expect(setUsersDisabledAction).not.toHaveBeenCalled()
    openActions('Ada Lovelace')
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Disable user' }))
    const dialog = await screen.findByRole('dialog', { name: 'Disable Ada Lovelace?' })
    expect(within(dialog).getByText(/signs users out and prevents new sign-ins/)).toBeVisible()
    expect(setUsersDisabledAction).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(setUsersDisabledAction).not.toHaveBeenCalled()
  })

  it('disables only after confirmation, shows pending feedback, and then offers Enable user', async () => {
    let finish!: (result: ActionResult<ActionResult<PublicUser>[]>) => void
    vi.mocked(setUsersDisabledAction).mockReturnValue(
      new Promise(resolve => {
        finish = resolve
      })
    )
    renderUsers()
    openActions('Ada Lovelace')
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Disable user' }))
    const dialog = await screen.findByRole('dialog', { name: 'Disable Ada Lovelace?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Disable user' }))
    expect(setUsersDisabledAction).toHaveBeenCalledExactlyOnceWith(['operator'], true)
    expect(within(dialog).getByRole('button', { name: 'Disabling…' })).toBeDisabled()
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeDisabled()
    act(() => {
      finish(actionOk([actionOk({ ...previewUsers[0], disabled: true })]))
    })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    const row = screen.getByRole('row', { name: /Ada Lovelace/ })
    expect(within(row).getByText('Disabled', { exact: true })).toBeVisible()
    openActions('Ada Lovelace')
    expect(await screen.findByRole('menuitem', { name: 'Enable user' })).toBeVisible()
  })

  it('keeps the current status and confirmation after a rejected disable request', async () => {
    vi.mocked(setUsersDisabledAction).mockResolvedValue(
      actionOk([actionError({ message: 'Cannot remove or disable the last active admin.', code: 'conflict' })])
    )
    renderUsers()
    openActions('Ada Lovelace')
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Disable user' }))
    const dialog = await screen.findByRole('dialog', { name: 'Disable Ada Lovelace?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Disable user' }))
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({
          variant: 'danger',
          description: 'It changed or is in use. Refresh and try again. Cannot remove or disable the last active admin.'
        })
      )
    )
    expect(dialog).toBeVisible()
    expect(within(dialog).getByRole('button', { name: 'Disable user' })).toBeEnabled()
    expect(screen.getByText('Active', { exact: true })).toBeVisible()
  })

  it('signs an account out everywhere from its menu, after a question', async () => {
    vi.mocked(revokeAccountSessionsAction).mockResolvedValue(actionOk(3))
    renderUsers()
    openActions('Ada Lovelace')
    expect(await screen.findByRole('menuitem', { name: 'Edit user' })).toHaveAttribute(
      'href',
      '/admin/security/users/operator'
    )
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sign out all sessions' }))
    const dialog = within(await screen.findByRole('dialog', { name: /Sign out/ }))
    expect(revokeAccountSessionsAction).not.toHaveBeenCalled()
    fireEvent.click(dialog.getByRole('button', { name: 'Sign out all sessions' }))
    await waitFor(() =>
      expect(revokeAccountSessionsAction).toHaveBeenCalledExactlyOnceWith({ userId: 'operator', sessionId: null })
    )
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: '3 sessions signed out' }))
  })

  it('enables an account through the explicitly named action', async () => {
    vi.mocked(setUsersDisabledAction).mockResolvedValue(actionOk([actionOk({ ...previewUsers[1], disabled: false })]))
    renderUsers()
    openActions('Grace Hopper')
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Enable user' }))
    await waitFor(() => expect(setUsersDisabledAction).toHaveBeenCalledExactlyOnceWith(['reviewer'], false))
    await waitFor(() =>
      expect(
        within(screen.getByRole('row', { name: /Grace Hopper/ })).getByText('Active', { exact: true })
      ).toBeVisible()
    )
  })

  it('confirms bulk disables and skips accounts that are already disabled', async () => {
    vi.mocked(setUsersDisabledAction).mockResolvedValue(actionOk([actionOk({ ...previewUsers[0], disabled: true })]))
    renderUsers()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all matching rows' }))
    fireEvent.click(screen.getByRole('button', { name: 'Disable selected' }))
    const dialog = await screen.findByRole('dialog', { name: 'Disable Ada Lovelace?' })
    expect(setUsersDisabledAction).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Disable user' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(setUsersDisabledAction).toHaveBeenCalledExactlyOnceWith(['operator'], true)
    expect(screen.getByRole('button', { name: 'Disable selected' })).toBeDisabled()
  })

  it('retries only the failed users after a partially successful bulk disable', async () => {
    vi.mocked(setUsersDisabledAction)
      .mockResolvedValueOnce(
        actionOk([
          actionOk({ ...previewUsers[0], disabled: true }),
          actionError({ message: 'Account is protected.', code: 'conflict' })
        ])
      )
      .mockResolvedValueOnce(actionOk([actionOk({ ...previewUsers[1], disabled: true })]))
    renderUsers(previewUsers.map(user => ({ ...user, disabled: false })))
    const adaRow = screen.getByRole('row', { name: /Ada Lovelace/ })
    const graceRow = screen.getByRole('row', { name: /Grace Hopper/ })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all matching rows' }))
    fireEvent.click(screen.getByRole('button', { name: 'Disable selected' }))
    const dialog = await screen.findByRole('dialog', { name: 'Disable 2 users?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Disable users' }))
    await waitFor(() => expect(dialog).toHaveAccessibleName('Disable Grace Hopper?'))
    expect(within(adaRow).getByText('Disabled')).toBeVisible()
    expect(within(graceRow).getByText('Active')).toBeVisible()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Disable user' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(setUsersDisabledAction).toHaveBeenCalledTimes(2)
    expect(setUsersDisabledAction).toHaveBeenNthCalledWith(1, ['operator', 'reviewer'], true)
    expect(setUsersDisabledAction).toHaveBeenLastCalledWith(['reviewer'], true)
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({
        variant: 'danger',
        description: '1 succeeded, 1 failed. It changed or is in use. Refresh and try again. Account is protected.'
      })
    )
  })

  it('keeps the confirmation available after a connection failure', async () => {
    vi.mocked(setUsersDisabledAction).mockRejectedValue(new Error('Connection unavailable'))
    renderUsers()
    openActions('Ada Lovelace')
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Disable user' }))
    const dialog = await screen.findByRole('dialog', { name: 'Disable Ada Lovelace?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Disable user' }))
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: 'danger', description: 'Connection unavailable' })
      )
    )
    expect(within(dialog).getByRole('button', { name: 'Disable user' })).toBeEnabled()
    expect(screen.getByText('Active')).toBeVisible()
    // The server may have changed them before the connection was lost.
    expect(mocks.refresh).toHaveBeenCalledOnce()
  })

  it('deletes the selection in one request and keeps the users the server refused', async () => {
    vi.mocked(deleteUsersAction).mockResolvedValue(
      actionOk([actionOk(previewUsers[0]), actionError({ message: 'Account is protected.', code: 'conflict' })])
    )
    renderUsers()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all matching rows' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete selected' }))
    const dialog = await screen.findByRole('dialog', { name: 'Delete 2 selected users?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete users' }))
    await waitFor(() => expect(screen.queryByRole('row', { name: /Ada Lovelace/ })).toBeNull())
    expect(deleteUsersAction).toHaveBeenCalledExactlyOnceWith(['operator', 'reviewer'])
    expect(screen.getByRole('row', { name: /Grace Hopper/ })).toBeVisible()
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({
        variant: 'danger',
        description: '1 succeeded, 1 failed. It changed or is in use. Refresh and try again. Account is protected.'
      })
    )
  })
})
