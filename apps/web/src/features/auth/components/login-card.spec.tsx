import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { signInWithPassword } from '@/lib/http/account-session'
import { ActionResultError } from '@/shared/actions/action-result'
import LoginCard from './login-card'

vi.mock('@/lib/http/account-session', () => ({ signInWithPassword: vi.fn() }))

const signIn = vi.mocked(signInWithPassword)

const enterCredentials = () => {
  fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'admin' } })
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'correct-password' } })
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
}

describe('login card', () => {
  it('names the field that is empty', () => {
    render(<LoginCard />)
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(screen.getByLabelText('Username')).toHaveAccessibleDescription('Enter your username and password.')
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'admin' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(screen.getByLabelText('Password')).toHaveAccessibleDescription('Enter your password.')
    expect(signIn).not.toHaveBeenCalled()
  })

  it('performs a full navigation directly to forced password change after login', async () => {
    signIn.mockResolvedValue({ codeRequired: false, passwordChangeRequired: true })
    const navigate = vi.fn()
    render(<LoginCard navigate={navigate} />)
    enterCredentials()

    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/setup/password'))
  })

  it('sends the password again with the code, and stays at the code when it is refused', async () => {
    signIn.mockResolvedValueOnce({ codeRequired: true })
    signIn.mockRejectedValueOnce(
      new ActionResultError({ code: 'unauthenticated', message: 'Refused.', requestId: 'request-1' })
    )
    signIn.mockResolvedValueOnce({ codeRequired: false, passwordChangeRequired: false })
    const navigate = vi.fn()
    render(<LoginCard navigate={navigate} />)
    enterCredentials()

    const code = await screen.findByLabelText('Authenticator code')
    fireEvent.change(code, { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }))
    await waitFor(() => expect(code).toBeInvalid())
    expect(navigate).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Verify' }))
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/machines'))
    expect(signIn).toHaveBeenLastCalledWith({ username: 'admin', password: 'correct-password', code: '123456' })
  })
})
