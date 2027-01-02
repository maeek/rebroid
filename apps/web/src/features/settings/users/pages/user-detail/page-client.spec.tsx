import { fireEvent, render, screen, waitFor } from '@testing-library/react'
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
vi.mock('@/server/orchestrator/zones/actions', () => ({ placeInZonesAction: vi.fn() }))
vi.mock('@/shared/ui/zones/use-zone-directory', () => ({ useZoneDirectory: () => undefined }))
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
})

describe('the access of a user', () => {
  it('shows administrators with full access and no limits', () => {
    renderPage('access', { ...user, groupIds: ['admins', 'auditors'] })
    expect(screen.getByText('Full access')).toBeVisible()
    expect(screen.queryByRole('region', { name: 'Android devices' })).toBeNull()
    expect(screen.getAllByText('Unlimited')).toHaveLength(4)
    expect(screen.queryByRole('spinbutton')).toBeNull()
  })
})
