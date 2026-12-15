import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { revokeAccountSessionsAction } from '@/server/users/actions/revoke-account-sessions-action'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { filterGridByText } from '@/shared/testing/filter-grid-by-text'
import { renderWithLocale } from '@/test/i18n'
import { AccountSessionsSection } from './account-sessions-section'
import type { AccountSession } from '@/shared/contracts/account-session'

const refresh = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))
vi.mock('@/server/users/actions/revoke-account-sessions-action', () => ({
  revokeAccountSessionsAction: vi.fn()
}))

const session = (id: string, browser: string, current = false): AccountSession => ({
  id,
  browser,
  operatingSystem: 'Linux',
  signedInAt: '2026-12-01T10:00:00.000Z',
  lastActiveAt: '2026-12-01T11:00:00.000Z',
  current
})

const sessions = [session('current', 'Firefox', true), session('other-a', 'Chrome'), session('other-b', 'Safari')]

const rowFor = (browser: string, label = `${browser} on Linux`) => {
  const row = screen.getAllByRole('row').find(item => within(item).queryByText(label))
  if (!row) throw new Error(`No row for ${browser}`)
  return row
}

describe('account sessions selection', () => {
  beforeEach(() => {
    vi.mocked(revokeAccountSessionsAction).mockReset()
    refresh.mockReset()
  })

  it('does not offer the current session for selection', () => {
    render(<AccountSessionsSection sessions={sessions} />)
    expect(within(rowFor('Firefox')).queryByRole('checkbox', { name: 'Select row' })).toBeNull()
    expect(within(rowFor('Chrome')).getByRole('checkbox', { name: 'Select row' })).toBeInTheDocument()
  })

  it('signs out each selected session after confirmation and keeps failures selected', async () => {
    vi.mocked(revokeAccountSessionsAction).mockImplementation(async ({ sessionId }) =>
      sessionId === 'other-b' ? actionError({ message: 'Could not sign out sessions.' }) : actionOk(1)
    )
    render(<AccountSessionsSection sessions={sessions} />)
    fireEvent.click(within(rowFor('Chrome')).getByRole('checkbox', { name: 'Select row' }))
    fireEvent.click(within(rowFor('Safari')).getByRole('checkbox', { name: 'Select row' }))
    fireEvent.click(screen.getByRole('button', { name: 'Sign out selected (2)' }))

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Sign out 2 sessions?')).toBeVisible()
    expect(revokeAccountSessionsAction).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Sign out sessions' }))

    await waitFor(() => expect(refresh).toHaveBeenCalled())
    expect(revokeAccountSessionsAction).toHaveBeenCalledTimes(2)
    expect(revokeAccountSessionsAction).toHaveBeenCalledWith({ userId: undefined, sessionId: 'other-a' })
    expect(revokeAccountSessionsAction).toHaveBeenCalledWith({ userId: undefined, sessionId: 'other-b' })
    expect(within(rowFor('Chrome')).getByRole('checkbox', { name: 'Select row' })).not.toBeChecked()
    expect(within(rowFor('Safari')).getByRole('checkbox', { name: 'Select row' })).toBeChecked()
  })

  it('signs out only the selected sessions that the search still shows', async () => {
    vi.mocked(revokeAccountSessionsAction).mockResolvedValue(actionOk(1))
    render(<AccountSessionsSection sessions={sessions} />)
    fireEvent.click(within(rowFor('Chrome')).getByRole('checkbox', { name: 'Select row' }))
    fireEvent.click(within(rowFor('Safari')).getByRole('checkbox', { name: 'Select row' }))
    expect(screen.getByRole('button', { name: 'Sign out selected (2)' })).toBeVisible()

    await filterGridByText('chrome')
    expect(screen.queryByText('Safari on Linux')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Sign out selected (1)' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Sign out Chrome on Linux?')).toBeVisible()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Sign out session' }))

    await waitFor(() => expect(refresh).toHaveBeenCalled())
    expect(revokeAccountSessionsAction).toHaveBeenCalledTimes(1)
    expect(revokeAccountSessionsAction).toHaveBeenCalledWith({ userId: undefined, sessionId: 'other-a' })

    // The hidden row left the selection and does not come back selected when the search clears.
    await filterGridByText('')
    expect(within(rowFor('Safari')).getByRole('checkbox', { name: 'Select row' })).not.toBeChecked()
  })
})

describe('account sessions in Polish', () => {
  it('counts the selected sessions with Polish plural forms', async () => {
    const many = [...sessions, session('other-c', 'Edge'), session('other-d', 'Opera'), session('other-e', 'Brave')]
    renderWithLocale(<AccountSessionsSection sessions={many} />, 'pl')
    for (const browser of ['Chrome', 'Safari']) {
      fireEvent.click(
        within(rowFor(browser, `${browser} w systemie Linux`)).getByRole('checkbox', { name: 'Zaznacz wiersz' })
      )
    }
    fireEvent.click(screen.getByRole('button', { name: 'Wyloguj zaznaczone (2)' }))
    expect(within(await screen.findByRole('dialog')).getByText('Wylogować 2 sesje?')).toBeVisible()
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    for (const browser of ['Edge', 'Opera', 'Brave']) {
      fireEvent.click(
        within(rowFor(browser, `${browser} w systemie Linux`)).getByRole('checkbox', { name: 'Zaznacz wiersz' })
      )
    }
    fireEvent.click(screen.getByRole('button', { name: 'Wyloguj zaznaczone (5)' }))
    expect(within(await screen.findByRole('dialog')).getByText('Wylogować 5 sesji?')).toBeVisible()
  })
})
