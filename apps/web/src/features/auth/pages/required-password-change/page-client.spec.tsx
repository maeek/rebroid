import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { Toaster } from '@/components/ui/toaster'
import {
  completeRequiredPasswordChangeAction,
  skipRequiredPasswordChangeAction
} from '@/server/users/actions/complete-required-password-change-action'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { pagePath, withQuery } from '@/shared/navigation/path'
import { renderWithLocale } from '@/test/i18n'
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

it('skips with empty password fields and returns to the requested console page', async () => {
  const navigate = vi.fn()
  vi.mocked(skipRequiredPasswordChangeAction).mockResolvedValue(actionOk(undefined))
  render(
    <RequiredPasswordChangePageClient
      {...props}
      canSkip
      navigate={navigate}
    />
  )

  fireEvent.click(screen.getByRole('button', { name: 'Skip password change' }))

  await waitFor(() => expect(navigate).toHaveBeenCalledExactlyOnceWith(props.returnTo))
  expect(skipRequiredPasswordChangeAction).toHaveBeenCalledOnce()
})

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

it('says at the field that the passwords differ, and in a notification that the change failed', async () => {
  vi.mocked(completeRequiredPasswordChangeAction).mockResolvedValue(
    actionError({ code: 'validation', message: 'The current password is incorrect.' })
  )
  render(
    <>
      <RequiredPasswordChangePageClient
        {...props}
        canSkip={false}
      />
      <Toaster />
    </>
  )
  const confirm = screen.getByLabelText('Confirm password')
  fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'old-password' } })
  fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'new-password' } })
  fireEvent.change(confirm, { target: { value: 'other-password' } })
  fireEvent.click(screen.getByRole('button', { name: 'Update password' }))
  expect(confirm).toHaveAccessibleDescription('The new passwords do not match.')
  expect(completeRequiredPasswordChangeAction).not.toHaveBeenCalled()

  fireEvent.change(confirm, { target: { value: 'new-password' } })
  fireEvent.click(screen.getByRole('button', { name: 'Update password' }))
  expect(await screen.findByTestId('toast-danger')).toHaveTextContent('The current password is incorrect.')
  expect(confirm).toBeValid()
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

it.each([
  [2, 'Użyj co najmniej 2 znaków.'],
  [8, 'Użyj co najmniej 8 znaków.'],
  [22, 'Użyj co najmniej 22 znaków.']
])('states a minimum of %i characters in Polish', (passwordMinimumLength, hint) => {
  renderWithLocale(
    <RequiredPasswordChangePageClient
      {...props}
      passwordMinimumLength={passwordMinimumLength}
      canSkip={false}
    />,
    'pl'
  )

  expect(screen.getByText(hint)).toBeInTheDocument()
  expect(screen.getByText('Admin, ustaw nowe hasło, aby kontynuować.')).toBeInTheDocument()
})
