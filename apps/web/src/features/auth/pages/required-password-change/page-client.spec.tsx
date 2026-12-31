import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { signInWithPassword, signOut } from '@/lib/http/account-session'
import { completeRequiredPasswordChangeAction } from '@/server/users/actions/complete-required-password-change-action'
import { actionOk } from '@/shared/actions/action-result'
import { pagePath, withQuery } from '@/shared/navigation/path'
import { RequiredPasswordChangePageClient } from './page-client'

vi.mock('@/lib/http/account-session', () => ({ signInWithPassword: vi.fn(), signOut: vi.fn() }))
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

const changePassword = () => {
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
  return { navigate, submit }
}

it('signs in with the new password and loads the console anew', async () => {
  vi.mocked(signInWithPassword).mockResolvedValue({ codeRequired: false, passwordChangeRequired: false })
  const { navigate, submit } = changePassword()

  await waitFor(() => expect(navigate).toHaveBeenCalledExactlyOnceWith('/machines'))
  expect(signInWithPassword).toHaveBeenCalledExactlyOnceWith({ username: 'admin', password: 'new-password' })
  // The page is on its way out, so nothing may be sent again.
  expect(submit).toBeDisabled()
})

it('leads an account with MFA to the login page, because no session is open yet', async () => {
  vi.mocked(signInWithPassword).mockResolvedValue({ codeRequired: true })
  const { navigate } = changePassword()

  await waitFor(() => expect(signOut).toHaveBeenCalledWith('/login'))
  expect(navigate).not.toHaveBeenCalled()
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
