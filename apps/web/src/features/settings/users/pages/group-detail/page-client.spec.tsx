import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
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
vi.mock('@/server/orchestrator/zones/actions', () => ({ placeInZonesAction: vi.fn() }))
vi.mock('@/shared/ui/zones/use-zone-directory', () => ({ useZoneDirectory: () => undefined }))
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

beforeEach(() => {
  vi.resetAllMocks()
})

describe('the details of a group', () => {
  it('shows Administrators without limits to set and without a way to delete it', () => {
    renderPage('overview', administrators)
    expect(screen.getByText('Built-in')).toBeVisible()
    expect(screen.getByText('Unlimited')).toBeVisible()
    expect(screen.queryByRole('spinbutton')).toBeNull()
    expect(screen.queryByRole('switch')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Delete group' })).toBeNull()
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
