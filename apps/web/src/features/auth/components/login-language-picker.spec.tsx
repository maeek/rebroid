import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { renderWithLocale } from '@/test/i18n'
import { LoginLanguagePicker } from './login-language-picker'

const mocks = vi.hoisted(() => ({ refresh: vi.fn(), setLocale: vi.fn(), toast: vi.fn() }))
vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn(), useRouter: () => ({ refresh: mocks.refresh }) }))
vi.mock('@/server/users/actions/locale-actions', () => ({ setLoginLocaleAction: mocks.setLocale }))
vi.mock('@/hooks/use-toast', () => ({ toast: mocks.toast }))

const choose = (label: string, language: string) => {
  fireEvent.click(screen.getByRole('button', { name: label }))
  fireEvent.click(screen.getByRole('menuitemradio', { name: language }))
}

const checkedLanguage = (label: string) => {
  fireEvent.click(screen.getByRole('button', { name: label }))
  return screen.getByRole('menuitemradio', { checked: true })
}

describe('login page language picker', () => {
  beforeEach(() => vi.clearAllMocks())

  it('shows the page language and reloads the page in the chosen one', async () => {
    mocks.setLocale.mockResolvedValue(actionOk({ locale: 'pl' }))
    render(<LoginLanguagePicker />)

    expect(checkedLanguage('Language')).toHaveTextContent('English')
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Polski' }))

    expect(mocks.setLocale).toHaveBeenCalledExactlyOnceWith('pl')
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledOnce())
  })

  it('keeps the page language and explains when the change fails', async () => {
    mocks.setLocale.mockResolvedValue(actionError({ message: 'Unavailable' }))
    render(<LoginLanguagePicker />)

    choose('Language', 'Polski')

    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Could not change the language', variant: 'danger' })
      )
    )
    expect(checkedLanguage('Language')).toHaveTextContent('English')
    expect(mocks.refresh).not.toHaveBeenCalled()
  })

  it('labels the picker in the page language', () => {
    renderWithLocale(<LoginLanguagePicker />, 'pl')
    expect(checkedLanguage('Język')).toHaveTextContent('Polski')
  })
})
