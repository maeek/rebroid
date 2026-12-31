import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { completeRequiredPasswordChangeAction } from '@/server/users/actions/complete-required-password-change-action'
import { actionOk } from '@/shared/actions/action-result'
import { pagePath, withQuery } from '@/shared/navigation/path'
import { RequiredPasswordChangePageClient } from './page-client'

vi.mock('next-auth/react', () => ({ signIn: vi.fn(async () => ({ ok: true })), signOut: vi.fn() }))
vi.mock('@/server/users/actions/complete-required-password-change-action', () => ({
  skipRequiredPasswordChangeAction: vi.fn(),
  completeRequiredPasswordChangeAction: vi.fn()
}))

const props = {
  displayName: 'Admin',
  username: 'admin',
  passwordMinimumLength: 8,
  returnTo: withQuery(pagePath('/machines'), { view: 'all' })
}

it('signs in with the new password and loads the console anew', async () => {
  const navigate = vi.fn()
  vi.mocked(completeRequiredPasswordChangeAction).mockResolvedValue(
    actionOk({}) as Awaited<ReturnType<typeof completeRequiredPasswordChangeAction>>
  )
  render(
    <RequiredPasswordChangePageClient
      {...props}
      returnTo={undefined}
      canSkip={false}
      navigate={navigate}
    />
  )
  fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'old-password' } })
  fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'new-password' } })
  fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'new-password' } })
  const submit = screen.getByRole('button', { name: 'Update password' })
  fireEvent.click(submit)

  await waitFor(() => expect(navigate).toHaveBeenCalledExactlyOnceWith('/machines'))
  // The page is on its way out, so nothing may be sent again.
  expect(submit).toBeDisabled()
})

it('keeps passwords out of the URL if the form is submitted before hydration', () => {
  render(
    <RequiredPasswordChangePageClient
      {...props}
      canSkip
    />
  )

  expect(screen.getByLabelText('Current password')).toHaveProperty('form.method', 'post')
})
