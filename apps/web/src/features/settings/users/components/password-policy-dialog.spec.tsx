import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PasswordPolicyDialog } from './password-policy-dialog'

const mocks = vi.hoisted(() => ({
  savePasswordPolicyAction: vi.fn(),
  toast: vi.fn()
}))

vi.mock('@/server/web-settings/actions/save-password-policy-action', () => ({
  savePasswordPolicyAction: mocks.savePasswordPolicyAction
}))

vi.mock('@/hooks/use-toast', () => ({ toast: mocks.toast }))

describe('PasswordPolicyDialog', () => {
  beforeEach(() => {
    mocks.savePasswordPolicyAction.mockReset()
    mocks.toast.mockReset()
  })

  it('keeps policy controls out of the page until the dialog is opened', () => {
    render(<PasswordPolicyDialog initialPasswordMinimumLength={8} />)

    expect(screen.queryByLabelText('Minimum password length')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Password policy' }))

    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByLabelText('Minimum password length')).toHaveValue(8)
    expect(screen.getByRole('button', { name: 'Save policy' })).toBeDisabled()
  })

  it('shows pending feedback and closes after saving', async () => {
    let resolveSave:
      ((value: { ok: true; data: { passwordMinimumLength: number }; requestId: string }) => void) | undefined
    mocks.savePasswordPolicyAction.mockImplementation(
      () =>
        new Promise(resolve => {
          resolveSave = resolve
        })
    )
    render(<PasswordPolicyDialog initialPasswordMinimumLength={8} />)

    fireEvent.click(screen.getByRole('button', { name: 'Password policy' }))
    const minimum = screen.getByRole('spinbutton', { name: 'Minimum password length' })
    fireEvent.change(minimum, { target: { value: '' } })
    expect(minimum).toHaveValue(null)
    expect(screen.getByRole('button', { name: 'Save policy' })).toBeDisabled()
    fireEvent.change(minimum, { target: { value: '1' } })
    fireEvent.change(minimum, { target: { value: '12' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save policy' }))

    expect(screen.getByRole('button', { name: 'Saving…' })).toHaveAttribute('aria-busy', 'true')
    expect(mocks.savePasswordPolicyAction).toHaveBeenCalledWith({ passwordMinimumLength: 12 })

    resolveSave?.({ ok: true, data: { passwordMinimumLength: 12 }, requestId: 'request-1' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(mocks.toast).toHaveBeenCalledWith({ title: 'Password policy saved', variant: 'success' })
  })

  it('saves zero explicitly and shows the saved value when reopened', async () => {
    mocks.savePasswordPolicyAction.mockResolvedValue({
      ok: true,
      data: { passwordMinimumLength: 0 },
      requestId: 'request-1'
    })
    render(<PasswordPolicyDialog initialPasswordMinimumLength={8} />)

    fireEvent.click(screen.getByRole('button', { name: 'Password policy' }))
    const minimum = screen.getByRole('spinbutton', { name: 'Minimum password length' })
    fireEvent.change(minimum, { target: { value: '0' } })
    fireEvent.blur(minimum)
    expect(minimum).toHaveValue(0)
    fireEvent.click(screen.getByRole('button', { name: 'Save policy' }))

    expect(mocks.savePasswordPolicyAction).toHaveBeenCalledWith({ passwordMinimumLength: 0 })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    fireEvent.click(screen.getByRole('button', { name: 'Password policy' }))
    expect(screen.getByRole('spinbutton', { name: 'Minimum password length' })).toHaveValue(0)
    expect(screen.getByRole('button', { name: 'Save policy' })).toBeDisabled()
  })
})
