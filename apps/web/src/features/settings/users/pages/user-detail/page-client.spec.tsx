import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { administrators, auditors, operators } from '../../access-test-data'
import { previewUsers } from '../../users-preview-data'
import { UserPageClient, type UserView } from './page-client'
import type { PublicUser } from '@/shared/contracts/auth-user'

const mocks = vi.hoisted(() => ({
  updateUser: vi.fn(),
  setDisabled: vi.fn(),
  deleteUser: vi.fn(),
  refresh: vi.fn(),
  replace: vi.fn(),
  toast: vi.fn(),
  toastFailure: vi.fn(),
  preparePhoto: vi.fn()
}))
vi.mock('next/navigation', () => ({
  unstable_rethrow: vi.fn(),
  usePathname: () => '/',
  useRouter: () => ({ refresh: mocks.refresh, replace: mocks.replace })
}))
vi.mock('@/server/users/actions/update-user-action', () => ({ updateUserAction: mocks.updateUser }))
vi.mock('@/server/users/actions/bulk-account-actions', () => ({
  setUsersDisabledAction: mocks.setDisabled,
  deleteUsersAction: vi.fn()
}))
vi.mock('@/server/users/actions/delete-user-action', () => ({ deleteUserAction: mocks.deleteUser }))
vi.mock('@/server/users/actions/revoke-account-sessions-action', () => ({ revokeAccountSessionsAction: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ toast: mocks.toast, toastFailure: mocks.toastFailure }))
vi.mock('@/shared/model/media/icon-metadata', () => ({ optimizeIconFile: mocks.preparePhoto }))

const user: PublicUser = { ...previewUsers[0], disabled: false, groupIds: ['operators', 'auditors'] }
const groups = [operators, auditors, administrators]

const renderPage = (view: UserView, shown = user, currentUserId = 'someone-else') =>
  render(
    <UserPageClient
      id={shown.id}
      view={view}
      data={{ user: shown, groups, passwordMinimumLength: 12, currentUserId, sessions: [] }}
    />,
    { wrapper: FeatureFlagsProvider }
  )
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
const permission = (name: string) =>
  within(screen.getAllByRole('listitem').find(item => within(item).queryByText(name, { exact: true }))!)

beforeEach(() => {
  vi.resetAllMocks()
})

describe('the account of a user', () => {
  it('clears the marker of a field only after the server answers with the new value', async () => {
    renderPage('overview')
    const name = screen.getByRole('textbox', { name: 'Display name' })
    fireEvent.change(name, { target: { value: 'Updated user' } })
    expect(name).toHaveAccessibleDescription('Unsaved change')
    mocks.updateUser.mockResolvedValueOnce(actionError({ code: 'conflict', message: 'Try again' }))
    save()
    await waitFor(() => expect(mocks.toastFailure).toHaveBeenCalled())
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled())
    expect(name).toHaveAccessibleDescription('Unsaved change')
    expect(name).toHaveValue('Updated user')

    mocks.updateUser.mockResolvedValueOnce(actionOk({ ...user, name: 'Updated user' }))
    save()
    await waitFor(() => expect(name).not.toHaveAccessibleDescription('Unsaved change'))
    expect(name).toHaveValue('Updated user')
  })

  it('saves only the fields that changed', async () => {
    mocks.updateUser.mockResolvedValue(actionOk({ ...user, locale: 'pl' }))
    renderPage('overview')
    const language = screen.getByRole('combobox', { name: /Language/ })
    expect(language).toHaveTextContent('English')
    fireEvent.click(language)
    const polish = await screen.findByRole('option', { name: 'Polski' })
    fireEvent.pointerDown(polish, { pointerType: 'mouse' })
    fireEvent.click(polish)
    await waitFor(() => expect(language).toHaveTextContent('Polski'))
    expect(mocks.updateUser).not.toHaveBeenCalled()
    save()
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalled())
    expect(mocks.updateUser).toHaveBeenCalledExactlyOnceWith(user.id, { locale: 'pl' })
  })

  it.each(['replace', 'remove'])('waits for Save to %s the photo', async change => {
    const replacement = 'data:image/webp;base64,replacement'
    mocks.preparePhoto.mockResolvedValue(replacement)
    mocks.updateUser.mockResolvedValue(actionOk(user))
    renderPage('overview', { ...user, avatarDataUrl: 'data:image/webp;base64,original' })
    if (change === 'replace') {
      fireEvent.change(screen.getByLabelText('Profile photo'), {
        target: { files: [new File(['photo'], 'replacement.png', { type: 'image/png' })] }
      })
      await waitFor(() => expect(screen.getByText('replacement.png')).toBeVisible())
    } else {
      fireEvent.click(screen.getByRole('button', { name: 'Remove photo' }))
      expect(screen.getByText('Using initials')).toBeVisible()
    }
    expect(mocks.updateUser).not.toHaveBeenCalled()
    save()
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalled())
    expect(mocks.updateUser).toHaveBeenCalledExactlyOnceWith(user.id, {
      avatarDataUrl: change === 'replace' ? replacement : null
    })
  })

  it('marks a refused username at its field and moves there', async () => {
    mocks.updateUser.mockResolvedValue(
      actionError({ code: 'conflict', message: 'Taken', messageKey: 'errors.accounts.usernameTaken' })
    )
    renderPage('overview')
    const username = screen.getByRole('textbox', { name: /^Username/ })
    fireEvent.change(username, { target: { value: '  ' } })
    save()
    expect(username).toHaveAccessibleDescription(/Enter a username\./)
    expect(mocks.updateUser).not.toHaveBeenCalled()

    fireEvent.change(username, { target: { value: 'taken' } })
    expect(username).not.toBeInvalid()
    screen.getByRole('textbox', { name: 'Display name' }).focus()
    save()
    await waitFor(() => expect(username).toBeInvalid())
    await waitFor(() => expect(username).toHaveFocus())
    expect(username).toHaveValue('taken')
    expect(mocks.toastFailure).not.toHaveBeenCalled()
  })

  it('asks before it disables an account and applies that at once', async () => {
    mocks.setDisabled.mockResolvedValue(actionOk([actionOk({ ...user, disabled: true })]))
    renderPage('overview')
    fireEvent.click(screen.getByRole('switch', { name: 'Active account' }))
    const dialog = await screen.findByRole('dialog')
    expect(mocks.setDisabled).not.toHaveBeenCalled()
    expect(within(dialog).queryByText(/your own account/)).toBeNull()
    fireEvent.click(within(dialog).getByRole('button', { name: /^Disable/ }))
    await waitFor(() => expect(mocks.setDisabled).toHaveBeenCalledExactlyOnceWith([user.id], true))
    expect(mocks.updateUser).not.toHaveBeenCalled()
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalled())
  })

  it('enables an account without asking', async () => {
    mocks.setDisabled.mockResolvedValue(actionOk([actionOk(user)]))
    renderPage('overview', { ...user, disabled: true })
    fireEvent.click(screen.getByRole('switch', { name: 'Active account' }))
    await waitFor(() => expect(mocks.setDisabled).toHaveBeenCalledExactlyOnceWith([user.id], false))
  })

  it('warns people who disable themselves', async () => {
    renderPage('overview', user, user.id)
    expect(screen.getByText('Your account')).toBeVisible()
    fireEvent.click(screen.getByRole('switch', { name: 'Active account' }))
    expect(await screen.findByText('This is your own account, so you lose access as well.')).toBeVisible()
  })

  it('resets the password in a dialog, which marks a refused one', async () => {
    mocks.updateUser.mockResolvedValueOnce(
      actionError({
        code: 'validation',
        message: 'Too short',
        messageKey: 'errors.password.tooShort',
        messageValues: { minimum: 12 }
      })
    )
    renderPage('overview')
    fireEvent.click(screen.getByRole('button', { name: 'Reset password' }))
    const dialog = await screen.findByRole('dialog')
    const password = within(dialog).getByLabelText(/Temporary password/)
    fireEvent.change(password, { target: { value: 'short' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reset password' }))
    await waitFor(() => expect(password).toBeInvalid())

    mocks.updateUser.mockResolvedValueOnce(actionOk({ ...user, passwordChangeRequired: true }))
    fireEvent.change(password, { target: { value: 'long enough password' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reset password' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(mocks.updateUser).toHaveBeenLastCalledWith(user.id, { password: 'long enough password' })
  })

  it('goes to the list after it deletes the user', async () => {
    mocks.deleteUser.mockResolvedValue(actionOk(undefined))
    renderPage('overview')
    fireEvent.click(screen.getByRole('button', { name: 'Delete user' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: /^Delete/ }))
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith('/admin/security/users'))
    expect(mocks.deleteUser).toHaveBeenCalledExactlyOnceWith(user.id)
  })
})

describe('the access of a user', () => {
  const openAndroid = () => fireEvent.click(screen.getByRole('button', { name: /^Android devices/ }))

  it('shows what the groups come to before it saves them in their order', async () => {
    mocks.updateUser.mockResolvedValue(actionOk({ ...user, groupIds: ['auditors', 'operators'] }))
    renderPage('access')
    openAndroid()
    expect(permission('Create').getByText('Auditors denies it, Operators granted it.')).toBeVisible()
    expect(screen.getByText('From Auditors, the last group in the order.')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Move Auditors earlier' }))
    expect(permission('Create').getByText('Operators grants it, Auditors denied it.')).toBeVisible()
    expect(screen.getByText('From Operators, the last group in the order.')).toBeVisible()
    expect(mocks.updateUser).not.toHaveBeenCalled()
    save()
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalled())
    expect(mocks.updateUser).toHaveBeenCalledExactlyOnceWith(user.id, { groupIds: ['auditors', 'operators'] })
  })

  it('says that a user without a group may do nothing', () => {
    renderPage('access', { ...user, groupIds: ['auditors'] })
    expect(screen.queryByRole('list', { name: 'Order' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Remove Auditors' }))
    expect(screen.getByText('Without a group this user may do nothing.')).toBeVisible()
    expect(screen.getByText('Without a group, the standard limits apply.')).toBeVisible()
  })

  it('shows administrators with full access and no limits', () => {
    renderPage('access', { ...user, groupIds: ['admins', 'auditors'] })
    expect(screen.getByText('Full access')).toBeVisible()
    expect(screen.queryByRole('region', { name: 'Android devices' })).toBeNull()
    expect(screen.getAllByText('Unlimited')).toHaveLength(4)
    expect(screen.queryByRole('spinbutton')).toBeNull()
  })

  it('asks before people leave Administrators themselves', async () => {
    mocks.updateUser.mockResolvedValue(actionOk({ ...user, groupIds: ['auditors'] }))
    renderPage('access', { ...user, groupIds: ['admins', 'auditors'] }, user.id)
    const order = within(screen.getByRole('list', { name: 'Order' }))
    fireEvent.click(order.getByRole('button', { name: 'Remove Administrators' }))
    save()
    const dialog = await screen.findByRole('dialog', { name: 'Leave Administrators?' })
    expect(mocks.updateUser).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Leave Administrators' }))
    await waitFor(() => expect(mocks.updateUser).toHaveBeenCalledExactlyOnceWith(user.id, { groupIds: ['auditors'] }))
  })
})

it('leaves the sessions out of the own account of the administrator', () => {
  renderPage('overview', user, user.id)
  const sections = within(screen.getByRole('navigation', { name: 'User sections' }))
  expect(sections.getByRole('link', { name: 'Account' })).toHaveAttribute('aria-current', 'page')
  expect(sections.getByRole('link', { name: 'Access' })).toHaveAttribute(
    'href',
    `/admin/security/users/${user.id}/access`
  )
  expect(sections.queryByRole('link', { name: 'Sessions' })).toBeNull()
})

it.each(['overview', 'access', 'sessions'] as const)('shows %s without values before they are read', view => {
  render(
    <UserPageClient
      id={user.id}
      view={view}
    />,
    { wrapper: FeatureFlagsProvider }
  )
  expect(screen.getByRole('navigation', { name: 'User sections' })).toBeVisible()
  expect(screen.queryByRole('region', { name: 'Unsaved changes' })).toBeNull()
})
