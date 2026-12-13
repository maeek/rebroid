import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { skipRequiredPasswordChangeAction } from '@/server/users/actions/complete-required-password-change-action'
import { actionOk } from '@/shared/actions/action-result'
import { RequiredPasswordChangePageClient } from './page-client'

const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => router }))
vi.mock('@/server/users/actions/complete-required-password-change-action', () => ({
  skipRequiredPasswordChangeAction: vi.fn()
}))

const props = { displayName: 'Admin', username: 'admin', passwordMinimumLength: 8, returnTo: '/devices?view=all' }

it('skips with empty password fields and returns to the requested console page', async () => {
  vi.mocked(skipRequiredPasswordChangeAction).mockResolvedValue(actionOk(undefined))
  render(
    <RequiredPasswordChangePageClient
      {...props}
      canSkip
    />
  )

  fireEvent.click(screen.getByRole('button', { name: 'Skip password change' }))

  await waitFor(() => expect(router.replace).toHaveBeenCalledWith(props.returnTo))
  expect(skipRequiredPasswordChangeAction).toHaveBeenCalledOnce()
})

it('hides the skip option when the account must replace its password', () => {
  render(
    <RequiredPasswordChangePageClient
      {...props}
      canSkip={false}
    />
  )

  expect(screen.queryByRole('button', { name: 'Skip password change' })).not.toBeInTheDocument()
})

it('shows Restore from backup only when the entry offers it', () => {
  const { rerender } = render(
    <RequiredPasswordChangePageClient
      {...props}
      canSkip={false}
      restore={<button type='button'>Restore from backup</button>}
    />
  )
  expect(screen.getByRole('button', { name: 'Restore from backup' })).toBeInTheDocument()

  rerender(
    <RequiredPasswordChangePageClient
      {...props}
      canSkip={false}
    />
  )
  expect(screen.queryByRole('button', { name: 'Restore from backup' })).not.toBeInTheDocument()
})
