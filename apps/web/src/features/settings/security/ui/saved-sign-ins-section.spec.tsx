import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff, sendBff } from '@/lib/http/bff'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { SavedSignInsSection } from './saved-sign-ins-section'
import type { SavedSignIn } from '@rebroid/core/contracts/saved-sign-ins'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), sendBff: vi.fn() }))

const url = '/api/bff/saved-sign-ins'
const saved: SavedSignIn = {
  id: 'one',
  name: 'Work account',
  username: 'anna',
  domain: 'OFFICE',
  secret: 'password',
  createdAt: '2026-12-25T10:00:00.000Z',
  updatedAt: '2026-12-25T10:00:00.000Z'
}
const show = () => render(<SavedSignInsSection />, { wrapper: QueryClientWrapper })
const type = (dialog: HTMLElement, label: RegExp, value: string) =>
  fireEvent.change(within(dialog).getByLabelText(label), { target: { value } })
const save = (dialog: HTMLElement) => fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(getBff).mockResolvedValue({ signIns: [saved] })
  vi.mocked(sendBff).mockResolvedValue(saved)
})

describe('the saved sign-ins of an account', () => {
  it('shows the account and what is saved beside it', async () => {
    show()
    expect(await screen.findByText('Work account')).toBeInTheDocument()
    expect(screen.getByText('OFFICE\\anna · Password')).toBeInTheDocument()
  })

  it('keeps the saved password while nothing else is typed', async () => {
    show()
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Work account' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit Work account' })
    expect(within(dialog).getByLabelText(/^Password/, { selector: 'input[type=password]' })).toHaveValue('')
    type(dialog, /^User name/, 'maria')
    save(dialog)
    await waitFor(() =>
      expect(sendBff).toHaveBeenCalledExactlyOnceWith(
        `${url}/one`,
        { name: 'Work account', username: 'maria', domain: 'OFFICE' },
        'PATCH'
      )
    )
  })

  it('saves a password without a user name, for VNC', async () => {
    show()
    const add = await screen.findByRole('button', { name: 'Add sign-in' })
    await waitFor(() => expect(add).toBeEnabled())
    fireEvent.click(add)
    const dialog = await screen.findByRole('dialog', { name: 'Add sign-in' })
    save(dialog)
    expect(within(dialog).getByText('Enter the password.')).toBeInTheDocument()
    fireEvent.change(within(dialog).getByLabelText(/^Password/, { selector: 'input[type=password]' }), {
      target: { value: 'test-password' }
    })
    type(dialog, /^Name of the sign-in/, 'Lab screens')
    save(dialog)
    await waitFor(() =>
      expect(sendBff).toHaveBeenCalledExactlyOnceWith(url, {
        name: 'Lab screens',
        username: '',
        domain: '',
        secret: { type: 'password', password: 'test-password' }
      })
    )
  })

  it('deletes one after a question', async () => {
    show()
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Work account' }))
    const dialog = await screen.findByRole('dialog', { name: 'Delete Work account?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(sendBff).toHaveBeenCalledWith(`${url}/one`, {}, 'DELETE'))
  })
})
