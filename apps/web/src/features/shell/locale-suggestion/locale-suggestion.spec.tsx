import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Toaster } from '@/components/ui/toaster'
import { keepCurrentLocaleAction, updateCurrentLocaleAction } from '@/server/users/actions/locale-actions'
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

describe('LocaleSuggestion', () => {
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
})
