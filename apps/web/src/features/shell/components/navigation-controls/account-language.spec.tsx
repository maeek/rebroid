import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { NavigationAccount } from './account'
import { navigationPopupPositions } from './popup-position'

const mocks = vi.hoisted(() => ({ refresh: vi.fn(), saveLocale: vi.fn(), toast: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: mocks.refresh, push: vi.fn() }) }))
vi.mock('@/server/users/actions/locale-actions', () => ({ updateCurrentLocaleAction: mocks.saveLocale }))
vi.mock('@/hooks/use-toast', () => ({ toast: mocks.toast }))

const renderAccount = () =>
  render(
    <NavigationAccount
      initialUser={{ name: 'Ada', avatarDataUrl: null, isPlatformAdmin: false }}
      popupPosition={navigationPopupPositions.sidebar}
    />
  )

const openLanguageMenu = () => {
  fireEvent.click(screen.getByRole('menuitem', { name: /Language/ }))
}

describe('account menu language', () => {
  beforeEach(() => vi.clearAllMocks())

  it('shows the current language in its own name and saves the one chosen', async () => {
    mocks.saveLocale.mockResolvedValue(actionOk({}))
    renderAccount()

    fireEvent.click(screen.getByRole('button', { name: 'Account' }))
    expect(screen.getByRole('menuitem', { name: /Language/ })).toHaveTextContent('English')
    openLanguageMenu()
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Polski' }))

    expect(mocks.saveLocale).toHaveBeenCalledExactlyOnceWith('pl')
    expect(screen.getByRole('menuitemradio', { name: 'Polski' })).toHaveAttribute('aria-checked', 'true')
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledOnce())
    expect(mocks.toast).not.toHaveBeenCalled()
  })

  it('returns to the saved language and explains when saving fails', async () => {
    mocks.saveLocale.mockResolvedValue(actionError({ message: 'Database is locked.' }))
    renderAccount()
    fireEvent.click(screen.getByRole('button', { name: 'Account' }))
    openLanguageMenu()
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Polski' }))

    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Could not save the language', variant: 'danger' })
      )
    )
    expect(screen.getByRole('menuitemradio', { name: 'English' })).toHaveAttribute('aria-checked', 'true')
    expect(mocks.refresh).not.toHaveBeenCalled()
  })
})
