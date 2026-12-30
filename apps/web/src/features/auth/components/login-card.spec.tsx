import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { signIn } from 'next-auth/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { beginLoginAction } from '@/server/users/actions/begin-login-action'
import { actionError } from '@/shared/actions/action-result'
import { renderWithLocale } from '@/test/i18n'
import LoginCard from './login-card'

vi.mock('next-auth/react', () => ({ signIn: vi.fn() }))
vi.mock('@/server/users/actions/begin-login-action', () => ({ beginLoginAction: vi.fn() }))

const successfulAction = (mfaRequired: boolean, passwordChangeRequired = false) => ({
  ok: true as const,
  data: { mfaRequired, passwordChangeRequired },
  requestId: 'request-1'
})

describe('login card', () => {
  beforeEach(() => {
    vi.mocked(signIn).mockResolvedValue({ ok: true, error: null, status: 200, url: null })
  })

  it('does not show the MFA field before primary credentials are verified', () => {
    render(<LoginCard />)

    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Authenticator code')).not.toBeInTheDocument()
  })

  it('keeps credentials out of the URL if the form is submitted before hydration', () => {
    render(<LoginCard />)

    expect(screen.getByLabelText('Password')).toHaveProperty('form.method', 'post')
  })

  it('explains a refused sign-in in the active language', async () => {
    vi.mocked(beginLoginAction).mockResolvedValue(
      actionError(
        {
          code: 'unauthenticated',
          message: 'The username or password is incorrect.',
          messageKey: 'errors.auth.invalidCredentials'
        },
        'request-9'
      )
    )
    renderWithLocale(<LoginCard />, 'pl')

    fireEvent.change(screen.getByLabelText(/Nazwa użytkownika/), { target: { value: 'admin' } })
    fireEvent.change(screen.getByLabelText(/Hasło/), { target: { value: 'wrong-password' } })
    fireEvent.click(screen.getByRole('button', { name: 'Zaloguj się' }))

    expect(
      await screen.findByText(
        'Nie zalogowano. Nazwa użytkownika lub hasło są nieprawidłowe. Identyfikator żądania: request-9'
      )
    ).toBeVisible()
  })

  it('says at the password that the sign-in was refused, and above the button that nobody answered', async () => {
    vi.mocked(beginLoginAction).mockResolvedValueOnce(
      actionError({ code: 'unauthenticated', message: 'The username or password is incorrect.' })
    )
    render(<LoginCard />)
    const password = screen.getByLabelText('Password')
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'admin' } })
    fireEvent.change(password, { target: { value: 'wrong-password' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    await waitFor(() => expect(password).toHaveAccessibleDescription(/The username or password is incorrect/))
    expect(password).toBeInvalid()

    vi.mocked(beginLoginAction).mockRejectedValueOnce(new Error('offline'))
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('offline')
    expect(password).toBeValid()
  })

  it('names the field that is empty', () => {
    render(<LoginCard />)
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(screen.getByLabelText('Username')).toHaveAccessibleDescription('Enter your username and password.')
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'admin' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(screen.getByLabelText('Password')).toHaveAccessibleDescription('Enter your password.')
    expect(beginLoginAction).not.toHaveBeenCalled()
  })

  it('moves to the MFA screen only after valid credentials for an MFA-enabled account', async () => {
    vi.mocked(beginLoginAction).mockResolvedValue(successfulAction(true))
    render(<LoginCard />)

    fireEvent.change(screen.getByLabelText(/Username/), { target: { value: 'admin' } })
    fireEvent.change(screen.getByLabelText(/Password/), { target: { value: 'correct-password' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('heading', { name: 'Verify your identity' })).toBeInTheDocument()
    expect(screen.getByLabelText('Authenticator code')).toHaveFocus()
    expect(screen.getByLabelText('Authenticator code')).toHaveAttribute('inputmode', 'numeric')
    expect(screen.getByLabelText('Authenticator code')).toHaveAttribute('autocomplete', 'one-time-code')
    expect(signIn).not.toHaveBeenCalled()
  })

  it('switches code keyboards, clears stale input and returns to the requested page after recovery', async () => {
    vi.mocked(beginLoginAction).mockResolvedValue(successfulAction(true))
    const navigate = vi.fn()
    const target = '/automations/workflows/inventory/runs/one'
    render(
      <LoginCard
        navigate={navigate}
        returnTo={target}
      />
    )
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'operator' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'correct-password' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    const recover = await screen.findByRole('button', { name: 'Use a recovery code' })
    fireEvent.change(screen.getByLabelText('Authenticator code'), { target: { value: '123' } })
    fireEvent.click(recover)
    expect(screen.getByLabelText('Recovery code')).toHaveFocus()
    expect(screen.getByLabelText('Recovery code')).toHaveValue('')
    expect(screen.getByLabelText('Recovery code')).toHaveAttribute('inputmode', 'text')
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }))
    expect(screen.getByText('Enter your recovery code.')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Use authenticator instead' }))
    expect(screen.getByLabelText('Authenticator code')).toHaveFocus()
    expect(screen.queryByText('Enter your recovery code.')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Use a recovery code' }))
    fireEvent.change(screen.getByLabelText('Recovery code'), { target: { value: 'abcdef12-3456dead' } })
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }))
    await waitFor(() => expect(navigate).toHaveBeenCalledWith(target))
    expect(signIn).toHaveBeenCalledWith('credentials', {
      username: 'operator',
      password: 'correct-password',
      mfaCode: 'abcdef12-3456dead',
      redirect: false
    })
  })

  it('opens Devices after login', async () => {
    vi.mocked(beginLoginAction).mockResolvedValue(successfulAction(false))
    const navigate = vi.fn()
    render(<LoginCard navigate={navigate} />)

    fireEvent.change(screen.getByLabelText(/Username/), { target: { value: 'admin' } })
    fireEvent.change(screen.getByLabelText(/Password/), { target: { value: 'correct-password' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    await waitFor(() =>
      expect(signIn).toHaveBeenCalledWith('credentials', {
        username: 'admin',
        password: 'correct-password',
        mfaCode: undefined,
        redirect: false
      })
    )
    expect(navigate).toHaveBeenCalledWith('/machines')
  })

  it('performs a full navigation directly to forced password change after login', async () => {
    vi.mocked(beginLoginAction).mockResolvedValue(successfulAction(false, true))
    const navigate = vi.fn()
    render(<LoginCard navigate={navigate} />)

    fireEvent.change(screen.getByLabelText(/Username/), { target: { value: 'admin' } })
    fireEvent.change(screen.getByLabelText(/Password/), { target: { value: 'temporary-password' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/setup/password'))
  })

  it.each([false, true])('preserves the selected run through login (password change required: %s)', async required => {
    vi.mocked(beginLoginAction).mockResolvedValue(successfulAction(false, required))
    const navigate = vi.fn()
    const target = '/automations/workflows/inventory/runs/one'
    render(
      <LoginCard
        navigate={navigate}
        returnTo={target}
      />
    )
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'operator' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'current-password' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith(
        required ? '/setup/password?' + new URLSearchParams({ returnTo: target }).toString() : target
      )
    )
  })
})
