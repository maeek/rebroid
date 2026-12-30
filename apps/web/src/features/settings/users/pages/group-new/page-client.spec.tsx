import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { createUserGroupAction } from '@/server/users/actions/create-user-group-action'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { newGroupPermissions } from '@/shared/permissions/access-levels'
import { defaultUserQuota } from '@/shared/permissions/permissions'
import { operators } from '../../access-test-data'
import { NewGroupPageClient } from './page-client'

const push = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({
  unstable_rethrow: vi.fn(),
  usePathname: () => '/',
  useRouter: () => ({ push })
}))
vi.mock('@/server/users/actions/create-user-group-action', () => ({ createUserGroupAction: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn(), toastFailure: vi.fn() }))
vi.mock('@/shared/model/settings/use-resource-limit-bounds', () => ({ useResourceLimitBounds: () => null }))

const create = () => fireEvent.click(screen.getAllByRole('button', { name: /^Create/ })[0])

beforeEach(() => {
  vi.resetAllMocks()
})

it('creates a group from one page and goes to the list', async () => {
  vi.mocked(createUserGroupAction).mockResolvedValue(actionOk(operators))
  render(<NewGroupPageClient />, { wrapper: FeatureFlagsProvider })
  fireEvent.change(screen.getByRole('textbox', { name: /^Name/ }), { target: { value: 'Operators' } })
  fireEvent.click(screen.getByRole('switch', { name: 'Idle time' }))
  create()
  await waitFor(() => expect(push).toHaveBeenCalledWith('/admin/security/groups'))
  expect(createUserGroupAction).toHaveBeenCalledExactlyOnceWith({
    name: 'Operators',
    description: '',
    permissions: newGroupPermissions,
    quotas: { ...defaultUserQuota, maxSessionSeconds: null }
  })
})

it('marks a missing name, and keeps the page when the server refuses', async () => {
  vi.mocked(createUserGroupAction).mockResolvedValue(actionError({ code: 'conflict', message: 'No' }))
  render(<NewGroupPageClient />, { wrapper: FeatureFlagsProvider })
  create()
  const name = screen.getByRole('textbox', { name: /^Name/ })
  await waitFor(() => expect(name).toHaveFocus())
  expect(name).toHaveAccessibleDescription(/Enter a name\./)
  expect(createUserGroupAction).not.toHaveBeenCalled()

  fireEvent.change(name, { target: { value: 'Operators' } })
  expect(name).not.toBeInvalid()
  create()
  await waitFor(() => expect(createUserGroupAction).toHaveBeenCalledOnce())
  expect(name).toHaveValue('Operators')
  expect(push).not.toHaveBeenCalled()
})
