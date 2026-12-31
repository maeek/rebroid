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

  it('names the field that is empty', () => {
    render(<LoginCard />)
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(screen.getByLabelText('Username')).toHaveAccessibleDescription('Enter your username and password.')
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'admin' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(screen.getByLabelText('Password')).toHaveAccessibleDescription('Enter your password.')
    expect(beginLoginAction).not.toHaveBeenCalled()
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
})
