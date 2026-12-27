import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultUserQuota } from '@/shared/permissions/permissions'
import { GroupEditPage } from './group-edit-page'
import { UserEditPage } from './user-edit-page'
import { previewUsers } from './users-preview-data'
import type { UserGroup } from '@/shared/contracts/auth-user'

const mocks = vi.hoisted(() => ({
  updateUser: vi.fn(),
  updateGroup: vi.fn(),
  refresh: vi.fn(),
  toast: vi.fn(),
  preparePhoto: vi.fn()
}))
vi.mock('next/navigation', () => ({
  unstable_rethrow: vi.fn(),
  usePathname: () => '/',
  useRouter: () => ({ refresh: mocks.refresh })
}))
vi.mock('@/server/users/actions/update-user-action', () => ({ updateUserAction: mocks.updateUser }))
vi.mock('@/server/users/actions/update-user-group-action', () => ({ updateUserGroupAction: mocks.updateGroup }))
vi.mock('@/hooks/use-toast', () => ({ toast: mocks.toast }))
vi.mock('@/shared/model/settings/use-resource-limit-bounds', () => ({ useResourceLimitBounds: () => null }))
vi.mock('@/shared/model/media/icon-metadata', () => ({ optimizeIconFile: mocks.preparePhoto }))
const groups: UserGroup[] = [
  {
    id: 'operators',
    name: 'Operators',
    description: 'Operate apps',
    permissions: { 'applications:create': true },
    quotas: defaultUserQuota,
    createdAt: '',
    updatedAt: ''
  },
  {
    id: 'auditors',
    name: 'Auditors',
    description: 'Audit apps',
    permissions: { 'applications:create': false },
    quotas: defaultUserQuota,
    createdAt: '',
    updatedAt: ''
  }
]
const user = {
  ...previewUsers[0],
  groupIds: ['operators', 'auditors']
}
const selectOption = async (name: RegExp, option: string) => {
  const trigger = screen.getByRole('combobox', { name })
  fireEvent.click(trigger)
  const item = await screen.findByRole('option', { name: option })
  fireEvent.pointerDown(item, { pointerType: 'mouse' })
  fireEvent.click(item)
  await waitFor(() => expect(trigger).toHaveTextContent(option))
}

describe('access editors', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('clears user field markers only after the server acknowledges the new values', async () => {
    render(
      <UserEditPage
        user={user}
        groups={groups}
      />
    )
    const name = screen.getByRole('textbox', { name: 'Display name' })
    fireEvent.change(name, { target: { value: 'Updated user' } })
    expect(name).toHaveAccessibleDescription('Unsaved change')
    mocks.updateUser.mockResolvedValueOnce({
      ok: false,
      requestId: 'failed',
      error: { code: 'conflict', message: 'Try again' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled())
    expect(name).toHaveAccessibleDescription('Unsaved change')
    mocks.updateUser.mockResolvedValueOnce({ ok: true, requestId: 'saved', data: { ...user, name: 'Updated user' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(name).not.toHaveAccessibleDescription('Unsaved change'))
    expect(name).toHaveValue('Updated user')
    fireEvent.change(name, { target: { value: user.name } })
    expect(name).toHaveAccessibleDescription('Unsaved change')
    fireEvent.change(name, { target: { value: 'Updated user' } })
    expect(name).not.toHaveAccessibleDescription('Unsaved change')
  })

  it('changes the user language with the rest of the account and saves it on Save User', async () => {
    render(
      <UserEditPage
        user={user}
        groups={groups}
      />
    )
    expect(screen.getByRole('combobox', { name: /Language/ })).toHaveTextContent('English')
    await selectOption(/Language/, 'Polski')
    expect(mocks.updateUser).not.toHaveBeenCalled()
    mocks.updateUser.mockResolvedValueOnce({ ok: true, requestId: 'saved', data: { ...user, locale: 'pl' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() =>
      expect(mocks.updateUser).toHaveBeenCalledWith(user.id, expect.objectContaining({ locale: 'pl' }))
    )
  })

  it.each(['replace', 'remove'])('stages photo %s until Save User is pressed', async change => {
    const original = 'data:image/webp;base64,original'
    const replacement = 'data:image/webp;base64,replacement'
    mocks.preparePhoto.mockResolvedValue(replacement)
    mocks.updateUser.mockResolvedValue({ ok: true, data: user, requestId: 'saved' })
    render(
      <UserEditPage
        user={{ ...user, avatarDataUrl: original }}
        groups={groups}
      />
    )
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
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalled())
    expect(mocks.updateUser).toHaveBeenCalledExactlyOnceWith(
      user.id,
      expect.objectContaining({ avatarDataUrl: change === 'replace' ? replacement : null })
    )
  })

  it('edits membership from Permissions and previews effective access before saving the user', async () => {
    render(
      <UserEditPage
        user={user}
        groups={groups}
      />
    )
    fireEvent.click(screen.getByRole('tab', { name: 'Permissions' }))
    const edit = screen.getByRole('button', { name: 'Edit group membership' })
    fireEvent.click(edit)
    const dialog = within(screen.getByRole('dialog', { name: 'Edit group membership' }))
    fireEvent.click(dialog.getByRole('button', { name: 'Remove Auditors' }))
    fireEvent.keyDown(dialog.getByRole('combobox'), { key: 'Escape' })
    fireEvent.click(dialog.getByRole('button', { name: 'Apply membership' }))
    await waitFor(() => expect(edit).toHaveFocus())
    const permission = screen.getByRole('row', { name: /Create applications/ })
    expect(within(permission).getByText('From Operators')).toBeVisible()
    expect(mocks.updateUser).not.toHaveBeenCalled()
  })

  it('previews ordered group changes and saves the same order', async () => {
    mocks.updateUser.mockResolvedValue({ ok: true, data: user, requestId: 'saved' })
    render(
      <UserEditPage
        user={user}
        groups={groups}
      />
    )
    fireEvent.click(screen.getByRole('tab', { name: 'Permissions' }))
    const permission = screen
      .getAllByRole('row')
      .find(item => within(item).queryByText('Create applications', { exact: true }))!
    expect(within(permission).getByText('Not granted', { exact: true })).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: 'Groups' }))
    fireEvent.click(screen.getByRole('button', { name: 'Move Auditors earlier' }))
    fireEvent.click(screen.getByRole('tab', { name: 'Permissions' }))
    expect(within(permission).getByText('Granted', { exact: true })).toBeVisible()
    expect(within(permission).getByText('From Operators')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalled())
    expect(mocks.updateUser).toHaveBeenCalledWith(
      user.id,
      expect.objectContaining({
        groupIds: ['auditors', 'operators'],
        password: undefined
      })
    )
  })

  it('shows the Administrators group permissions and effective quotas without account overrides', () => {
    const administrators = { ...groups[0], id: 'admins', name: 'Administrators' }
    render(
      <UserEditPage
        user={{ ...user, groupIds: ['admins', 'auditors'] }}
        groups={[...groups, administrators]}
      />
    )
    fireEvent.click(screen.getByRole('tab', { name: 'Permissions' }))
    const permission = screen
      .getAllByRole('row')
      .find(item => within(item).queryByText('Create applications', { exact: true }))!
    expect(within(permission).getByText('Granted', { exact: true })).toBeVisible()
    expect(within(permission).getByText('From Administrators')).toBeVisible()
    expect(screen.queryByRole('combobox', { name: 'Override Delete applications' })).toBeNull()
    fireEvent.click(screen.getByRole('tab', { name: 'Quotas' }))
    expect(screen.getAllByText('Unlimited')).toHaveLength(4)
    expect(screen.queryByRole('spinbutton')).toBeNull()
  })

  it('clears a group quota to unlimited and saves it without changing the other quotas', async () => {
    const group = groups[0]
    const quotas = { ...group.quotas, maxOpenApps: null }
    mocks.updateGroup.mockResolvedValue({ ok: true, data: { ...group, quotas }, requestId: 'saved' })
    render(<GroupEditPage group={group} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Quotas' }))

    const limit = screen.getByRole('spinbutton', { name: 'Max Open Apps' })
    const resetName = 'Set Max Open Apps to unlimited'
    fireEvent.click(screen.getByRole('button', { name: resetName }))

    expect(limit).toHaveDisplayValue('')
    expect(limit).toHaveFocus()
    expect(screen.queryByRole('button', { name: resetName })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalled())
    expect(mocks.updateGroup).toHaveBeenCalledWith(group.id, expect.objectContaining({ quotas }))
  })

  it('retains edited group permissions after save failure and blocks duplicate saves while pending', async () => {
    let resolve: (value: unknown) => void = () => undefined
    mocks.updateGroup.mockImplementation(
      () =>
        new Promise(done => {
          resolve = done
        })
    )
    render(<GroupEditPage group={groups[0]} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Permissions' }))
    expect(screen.queryByRole('spinbutton', { name: 'Max Open Apps' })).toBeNull()
    await selectOption(/^Set Start applications$/, 'Grant')
    fireEvent.click(screen.getByRole('tab', { name: 'Quotas' }))
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Max Open Apps' }), { target: { value: '7' } })
    expect(screen.queryByRole('table')).toBeNull()
    fireEvent.click(screen.getByRole('tab', { name: 'Permissions' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(within(screen.getByRole('region', { name: 'Unsaved changes' })).getByRole('status')).toHaveTextContent(
      'Saving changes…'
    )
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled()
    expect(screen.getByRole('combobox', { name: 'Set Start applications' })).toBeDisabled()
    expect(mocks.updateGroup).toHaveBeenCalledTimes(1)
    expect(mocks.updateGroup).toHaveBeenCalledWith(
      groups[0].id,
      expect.objectContaining({
        permissions: { 'applications:create': true, 'applications:start': true },
        quotas: { ...defaultUserQuota, maxOpenApps: 7 }
      })
    )
    resolve({
      ok: false,
      requestId: 'failed',
      error: { code: 'conflict', message: 'Could not save', requestId: 'failed' }
    })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled())
    expect(screen.getByRole('combobox', { name: 'Set Start applications' })).toHaveTextContent('Grant')
    fireEvent.click(screen.getByRole('tab', { name: 'Quotas' }))
    expect(screen.getByRole('spinbutton', { name: 'Max Open Apps' })).toHaveValue(7)
    expect(mocks.refresh).not.toHaveBeenCalled()
  })
})
