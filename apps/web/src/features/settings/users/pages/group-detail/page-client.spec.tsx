import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { administrators, operators } from '../../access-test-data'
import { GroupPageClient, type GroupView } from './page-client'
import type { UserGroup } from '@/shared/contracts/auth-user'

const mocks = vi.hoisted(() => ({
  updateGroup: vi.fn(),
  deleteGroups: vi.fn(),
  refresh: vi.fn(),
  replace: vi.fn()
}))
vi.mock('next/navigation', () => ({
  unstable_rethrow: vi.fn(),
  usePathname: () => '/',
  useRouter: () => ({ refresh: mocks.refresh, replace: mocks.replace })
}))
vi.mock('@/server/users/actions/update-user-group-action', () => ({ updateUserGroupAction: mocks.updateGroup }))
vi.mock('@/server/users/actions/bulk-account-actions', () => ({ deleteUserGroupsAction: mocks.deleteGroups }))
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn(), toastFailure: vi.fn() }))
vi.mock('@/shared/model/settings/use-resource-limit-bounds', () => ({ useResourceLimitBounds: () => null }))

const renderPage = (view: GroupView, group: UserGroup = operators) =>
  render(
    <GroupPageClient
      id={group.id}
      view={view}
      data={{ group, memberCount: 3 }}
    />,
    { wrapper: FeatureFlagsProvider }
  )
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

beforeEach(() => {
  vi.resetAllMocks()
})

describe('the details of a group', () => {
  it('turns one limit off without changing the others', async () => {
    // The amount shown is rounded, and the exact one stays.
    const group = { ...operators, quotas: { ...operators.quotas, maxMemoryMb: 4099 } }
    const quotas = { ...group.quotas, maxOpenApps: null }
    mocks.updateGroup.mockResolvedValue(actionOk({ ...group, quotas }))
    renderPage('overview', group)
    const limit = screen.getByRole('switch', { name: 'Open machines' })
    expect(limit).toBeChecked()
    fireEvent.click(limit)
    expect(screen.queryByRole('spinbutton', { name: 'Open machines' })).toBeNull()
    save()
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalled())
    expect(mocks.updateGroup).toHaveBeenCalledExactlyOnceWith(group.id, { quotas })
  })

  it('takes memory in GiB', async () => {
    mocks.updateGroup.mockResolvedValue(actionOk(operators))
    renderPage('overview')
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Memory per device' }), { target: { value: '2.5' } })
    save()
    await waitFor(() =>
      expect(mocks.updateGroup).toHaveBeenCalledExactlyOnceWith(operators.id, {
        quotas: { ...operators.quotas, maxMemoryMb: 2560 }
      })
    )
  })

  it('marks what cannot be saved and moves to the first of it', async () => {
    renderPage('overview')
    const name = screen.getByRole('textbox', { name: /^Name/ })
    const limit = screen.getByRole('spinbutton', { name: 'Open machines' })
    fireEvent.change(name, { target: { value: '' } })
    fireEvent.change(limit, { target: { value: '21' } })
    save()
    await waitFor(() => expect(name).toHaveFocus())
    expect(name).toHaveAccessibleDescription(/Enter a name\./)
    expect(limit).toHaveAccessibleDescription(/Enter a whole number from 1 to 20\./)
    expect(mocks.updateGroup).not.toHaveBeenCalled()
  })

  it('keeps the edits of a save that failed', async () => {
    mocks.updateGroup.mockResolvedValue(actionError({ code: 'conflict', message: 'Could not save' }))
    renderPage('overview')
    fireEvent.change(screen.getByRole('textbox', { name: 'Description' }), { target: { value: 'Who runs it' } })
    save()
    await waitFor(() => expect(mocks.updateGroup).toHaveBeenCalledWith(operators.id, { description: 'Who runs it' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled())
    expect(screen.getByRole('textbox', { name: 'Description' })).toHaveValue('Who runs it')
    expect(mocks.refresh).not.toHaveBeenCalled()
  })

  it('goes to the list after it deletes the group', async () => {
    mocks.deleteGroups.mockResolvedValue(actionOk([actionOk(operators)]))
    renderPage('overview')
    fireEvent.click(screen.getByRole('button', { name: 'Delete group' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: /^Delete/ }))
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith('/admin/security/groups'))
  })

  it('shows Administrators without limits to set and without a way to delete it', () => {
    renderPage('overview', administrators)
    expect(screen.getByText('Built-in')).toBeVisible()
    expect(screen.getByText('Unlimited')).toBeVisible()
    expect(screen.queryByRole('spinbutton')).toBeNull()
    expect(screen.queryByRole('switch')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Delete group' })).toBeNull()
  })
})

describe('the permissions of a group', () => {
  it('counts and reviews them, and keeps them when the save fails', async () => {
    let resolve: (value: unknown) => void = () => undefined
    mocks.updateGroup.mockImplementation(
      () =>
        new Promise(done => {
          resolve = done
        })
    )
    renderPage('permissions')
    fireEvent.click(screen.getByRole('button', { name: /^Android devices/ }))
    fireEvent.click(screen.getByRole('switch', { name: 'Start' }))
    fireEvent.click(screen.getByRole('switch', { name: 'Stop' }))
    const bar = within(screen.getByRole('region', { name: 'Unsaved changes' }))
    expect(bar.getByText('2 unsaved changes')).toBeVisible()
    expect(bar.getByText('· affects 3 members')).toBeInTheDocument()
    fireEvent.click(bar.getByRole('button', { name: 'Review' }))
    const review = within(screen.getByRole('dialog', { name: 'Review permissions' }))
    expect(review.getByText('2 permissions change. 3 members are affected as soon as you save.')).toBeVisible()
    fireEvent.click(review.getByRole('button', { name: 'Keep editing' }))
    fireEvent.click(screen.getByRole('switch', { name: /^Stop/ }))

    save()
    expect(within(screen.getByRole('region', { name: 'Unsaved changes' })).getByRole('status')).toHaveTextContent(
      'Saving changes…'
    )
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled()
    expect(screen.getByRole('switch', { name: /^Start/ })).toHaveAttribute('aria-disabled', 'true')
    expect(mocks.updateGroup).toHaveBeenCalledExactlyOnceWith(operators.id, {
      permissions: { 'applications:create': true, 'applications:start': true }
    })
    resolve(actionError({ code: 'conflict', message: 'Could not save' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled())
    expect(screen.getByRole('switch', { name: /^Start/ })).toBeChecked()
    expect(mocks.refresh).not.toHaveBeenCalled()
  })
})

it.each(['overview', 'permissions'] as const)('shows %s without values before they are read', view => {
  render(
    <GroupPageClient
      id={operators.id}
      view={view}
    />,
    { wrapper: FeatureFlagsProvider }
  )
  expect(screen.getByRole('navigation', { name: 'Group sections' })).toBeVisible()
  expect(screen.queryByRole('region', { name: 'Unsaved changes' })).toBeNull()
})
