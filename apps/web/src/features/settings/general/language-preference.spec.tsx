import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { renderWithLocale } from '@/test/i18n'
import { GeneralSettingsForm } from './general-settings-form'
import type { Locale } from '@/i18n/locales'

const mocks = vi.hoisted(() => ({ refresh: vi.fn(), saveLocale: vi.fn(), toast: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: mocks.refresh, push: vi.fn() }) }))
vi.mock('@/server/users/actions/locale-actions', () => ({ updateCurrentLocaleAction: mocks.saveLocale }))
vi.mock('@/server/users/actions/update-current-accent-color-action', () => ({
  updateCurrentAccentColorAction: vi.fn()
}))
vi.mock('@/hooks/use-toast', () => ({ toast: mocks.toast }))

const user = (locale: Locale) => ({
  name: 'Ada',
  avatarDataUrl: null,
  accentColor: 'blue' as const,
  locale,
  canEditAvatar: true
})

const chooseLanguage = (current: string, next: string) => {
  fireEvent.click(screen.getByRole('combobox', { name: current }))
  const option = screen.getByRole('option', { name: next })
  fireEvent.pointerDown(option, { pointerType: 'mouse' })
  fireEvent.click(option)
}

describe('language preference', () => {
  beforeEach(() => vi.clearAllMocks())

  it('saves the chosen language right away and refreshes the page in it', async () => {
    mocks.saveLocale.mockResolvedValue(actionOk({}))
    render(<GeneralSettingsForm user={user('en')} />)

    const select = screen.getByRole('combobox', { name: 'Language' })
    expect(select).toHaveTextContent('English')
    chooseLanguage('Language', 'Polski')

    expect(mocks.saveLocale).toHaveBeenCalledExactlyOnceWith('pl')
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledOnce())
    expect(select).toHaveTextContent('Polski')
  })

  it('returns to the saved language and explains when saving fails', async () => {
    mocks.saveLocale.mockResolvedValue(actionError({ message: 'Database is locked.' }))
    render(<GeneralSettingsForm user={user('en')} />)

    chooseLanguage('Language', 'Polski')

    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Could not save the language', variant: 'danger' })
      )
    )
    expect(screen.getByRole('combobox', { name: 'Language' })).toHaveTextContent('English')
    expect(mocks.refresh).not.toHaveBeenCalled()
  })

  it('names each language in its own language whatever the interface language', () => {
    renderWithLocale(<GeneralSettingsForm user={user('pl')} />, 'pl')

    const select = screen.getByRole('combobox', { name: 'Język' })
    expect(select).toHaveTextContent('Polski')
    fireEvent.click(select)
    expect(screen.getByRole('option', { name: 'English' })).toHaveAttribute('lang', 'en')
  })
})
