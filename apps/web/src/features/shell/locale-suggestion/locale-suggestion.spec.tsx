import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Toaster } from '@/components/ui/toaster'
import { toast } from '@/hooks/use-toast'
import { keepCurrentLocaleAction, updateCurrentLocaleAction } from '@/server/users/actions/locale-actions'
import { renderWithLocale } from '@/test/i18n'
import { LocaleSuggestion } from './locale-suggestion'

vi.mock('@/server/users/actions/locale-actions', () => ({
  updateCurrentLocaleAction: vi.fn(async (locale: string) => ({ ok: true, data: { locale }, requestId: 'r1' })),
  keepCurrentLocaleAction: vi.fn(async () => ({ ok: true, data: { localeSource: 'user' }, requestId: 'r2' }))
}))

const navigation = vi.hoisted(() => ({ pathname: '/machines' }))
vi.mock('next/navigation', () => ({ usePathname: () => navigation.pathname }))

const stubBrowserLanguages = (languages: string[]) =>
  vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(languages)

const suggestion = (props: Partial<Parameters<typeof LocaleSuggestion>[0]> = {}) => (
  <>
    <LocaleSuggestion
      userId='user-1'
      localeSource='default'
      inForcedPasswordChange={false}
      {...props}
    />
    <Toaster />
  </>
)

const renderSuggestion = (props?: Partial<Parameters<typeof LocaleSuggestion>[0]>) => render(suggestion(props))

const dismissalKey = 'rebroid:locale-suggestion:user-1:pl'

/** Lets the suggestion's deferred check run, so an absent toast means it was not offered. */
const settle = () => act(() => new Promise(resolve => setTimeout(resolve, 10)))

beforeEach(() => {
  window.localStorage.clear()
  navigation.pathname = '/machines'
})

afterEach(() => {
  vi.clearAllMocks()
  vi.restoreAllMocks()
})

describe('LocaleSuggestion', () => {
  it('offers the browser language in that language and switches to it', async () => {
    stubBrowserLanguages(['pl-PL', 'en-US'])
    renderSuggestion()

    expect(await screen.findByText('Ta aplikacja jest dostępna po polsku.')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Przełącz na polski' }))

    expect(updateCurrentLocaleAction).toHaveBeenCalledWith('pl')
    expect(keepCurrentLocaleAction).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.queryByText('Ta aplikacja jest dostępna po polsku.')).toBeNull())
    expect(window.localStorage.length).toBe(0)
  })

  it('keeps the current language, asking in that language', async () => {
    stubBrowserLanguages(['en-GB'])
    renderWithLocale(suggestion(), 'pl')

    expect(await screen.findByText('Rebroid is available in English.')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Zostaw polski' }))

    expect(keepCurrentLocaleAction).toHaveBeenCalledOnce()
    expect(updateCurrentLocaleAction).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.queryByText('Rebroid is available in English.')).toBeNull())
    expect(window.localStorage.length).toBe(0)
  })

  it('remembers a close without an answer in this browser only', async () => {
    stubBrowserLanguages(['de-DE', 'pl'])
    const { unmount } = renderSuggestion()

    await screen.findByText('Ta aplikacja jest dostępna po polsku.')
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))

    await waitFor(() => expect(window.localStorage.getItem(dismissalKey)).not.toBeNull())
    expect(updateCurrentLocaleAction).not.toHaveBeenCalled()
    expect(keepCurrentLocaleAction).not.toHaveBeenCalled()

    unmount()
    renderSuggestion()
    await settle()
    expect(screen.queryByText('Ta aplikacja jest dostępna po polsku.')).toBeNull()
  })

  it('stays away after the user chose a language, during password change and in the full-screen viewer', async () => {
    stubBrowserLanguages(['pl-PL'])
    const { unmount } = renderSuggestion({ localeSource: 'user' })
    await settle()
    unmount()
    const forced = renderSuggestion({ inForcedPasswordChange: true })
    await settle()
    forced.unmount()
    navigation.pathname = '/viewer/devices/device-1'
    renderSuggestion()
    await settle()

    expect(screen.queryByText('Ta aplikacja jest dostępna po polsku.')).toBeNull()
  })

  it('does not stack with an error toast', async () => {
    stubBrowserLanguages(['pl-PL'])
    render(<Toaster />)
    let error: ReturnType<typeof toast> | undefined
    act(() => {
      error = toast({ title: 'Could not load devices', variant: 'danger' })
    })
    render(
      <LocaleSuggestion
        userId='user-1'
        localeSource='default'
        inForcedPasswordChange={false}
      />
    )
    await settle()

    expect(screen.getByText('Could not load devices')).toBeVisible()
    expect(screen.queryByText('Ta aplikacja jest dostępna po polsku.')).toBeNull()
    act(() => error?.dismiss())
  })
})
