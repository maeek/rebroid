import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { signIn } from 'next-auth/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { beginLoginAction } from '@/server/users/actions/begin-login-action'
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
    expect(screen.queryByLabelText(/Authentication or recovery code/)).not.toBeInTheDocument()
  })

  it('moves to the MFA screen only after valid credentials for an MFA-enabled account', async () => {
    vi.mocked(beginLoginAction).mockResolvedValue(successfulAction(true))
    render(<LoginCard />)

    fireEvent.change(screen.getByLabelText(/Username/), { target: { value: 'admin' } })
    fireEvent.change(screen.getByLabelText(/Password/), { target: { value: 'correct-password' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('heading', { name: 'Verify your identity' })).toBeInTheDocument()
    expect(screen.getByLabelText(/Authentication or recovery code/)).toBeInTheDocument()
    expect(signIn).not.toHaveBeenCalled()
  })

  it.each([
    [false, '/apps'],
    [true, '/platform']
  ] as const)('opens the viewport landing page after login (desktop: %s)', async (desktop, destination) => {
    vi.stubGlobal('matchMedia', () => ({ matches: desktop }))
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
    expect(navigate).toHaveBeenCalledWith(destination)
  })

  it('performs a full navigation directly to forced password change after login', async () => {
    vi.mocked(beginLoginAction).mockResolvedValue(successfulAction(false, true))
    const navigate = vi.fn()
    render(<LoginCard navigate={navigate} />)

    fireEvent.change(screen.getByLabelText(/Username/), { target: { value: 'admin' } })
    fireEvent.change(screen.getByLabelText(/Password/), { target: { value: 'temporary-password' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/account/required-password-change'))
  })

  it.each([false, true])('preserves the selected run through login (password change required: %s)', async required => {
    vi.mocked(beginLoginAction).mockResolvedValue(successfulAction(false, required))
    const navigate = vi.fn()
    const target = '/automations/inventory/traces?run=one'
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
        required ? '/account/required-password-change?' + new URLSearchParams({ returnTo: target }).toString() : target
      )
    )
  })
})
