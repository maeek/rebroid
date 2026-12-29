// @vitest-environment jsdom

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  recordNotification,
  resetNotificationInbox,
  type InboxNotification
} from '@/shared/model/notifications/notification-inbox'
import { renderWithLocale } from '@/test/i18n'
import { groupNotificationsByDay, NotificationBell } from './notification-bell'
import { navigationPopupPositions } from './popup-position'
import type { Route } from 'next'

const at = (date: string) => new Date(date).getTime()

const notification = (id: string, createdAt: number): InboxNotification => ({
  id,
  title: id,
  tone: 'info',
  createdAt,
  read: false
})

describe('groupNotificationsByDay', () => {
  it('splits newest-first notifications into today, yesterday and earlier', () => {
    const now = at('2026-12-09T15:00:00')
    const groups = groupNotificationsByDay(
      [
        notification('a', at('2026-12-09T14:55:00')),
        notification('b', at('2026-12-09T00:00:00')),
        notification('c', at('2026-12-08T23:59:59')),
        notification('d', at('2026-12-08T00:00:00')),
        notification('e', at('2026-12-07T23:59:59'))
      ],
      now
    )

    expect(groups.map(group => [group.label, group.items.map(item => item.id)])).toEqual([
      ['Today', ['a', 'b']],
      ['Yesterday', ['c', 'd']],
      ['Earlier', ['e']]
    ])
  })

  it('keeps one unlabelled group until the clock is known', () => {
    const groups = groupNotificationsByDay([notification('a', 1), notification('b', 2)], null)

    expect(groups).toEqual([{ label: null, items: [notification('a', 1), notification('b', 2)] }])
  })
})

describe('NotificationBell', () => {
  beforeEach(() => {
    window.sessionStorage.clear()
    resetNotificationInbox()
  })

  afterEach(() => {
    window.sessionStorage.clear()
    resetNotificationInbox()
  })

  const renderBell = () => render(<NotificationBell popupPosition={navigationPopupPositions.sidebarEnd} />)

  it('shows unread notifications under a day heading and marks them read', async () => {
    recordNotification({ title: 'Workflow run finished', tone: 'success' })
    recordNotification({
      title: 'Connecting devices is unavailable',
      description: 'External devices are turned off or their broker is not ready.',
      tone: 'warning'
    })
    renderBell()

    fireEvent.click(screen.getByRole('button', { name: 'Notifications, 2 unread' }))

    expect(await screen.findByText('2 new')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Today' })).toBeTruthy()
    expect(screen.getByText('External devices are turned off or their broker is not ready.')).toBeTruthy()
    expect(screen.getAllByText('(unread)', { exact: false })).toHaveLength(2)

    fireEvent.click(screen.getByRole('button', { name: 'Mark all as read' }))

    await waitFor(() => expect(screen.queryByText('2 new')).toBeNull())
    expect(screen.queryByText('(unread)', { exact: false })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Mark all as read' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Clear all' })).toBeTruthy()
  })

  it('follows the link of a notice and closes', async () => {
    recordNotification({ title: 'db keeps restarting', tone: 'danger', href: '/admin/system/alerts' as Route })
    recordNotification({ title: 'Older', tone: 'info', createdAt: Date.now() - 60_000 })
    renderBell()
    fireEvent.click(screen.getByRole('button', { name: /Notifications/ }))

    const link = await screen.findByRole('link', { name: 'db keeps restarting' })
    expect(link).toHaveAttribute('href', '/admin/system/alerts')
    expect(screen.getAllByRole('listitem').map(item => item.textContent)[1]).toContain('Older')
    link.addEventListener('click', event => event.preventDefault())
    fireEvent.click(link)
    await waitFor(() => expect(screen.queryByRole('link')).toBeNull())
  })

  it('clears the inbox into the empty state', async () => {
    recordNotification({ title: 'APK added to the library', tone: 'info' })
    renderBell()

    fireEvent.click(screen.getByRole('button', { name: 'Notifications, 1 unread' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Clear all' }))

    expect(await screen.findByText("You're all caught up")).toBeTruthy()
    expect(screen.queryByText('APK added to the library')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Clear all' })).toBeNull()
  })

  it('shows notifications that arrive while the popup is open', async () => {
    renderBell()

    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }))
    expect(await screen.findByText("You're all caught up")).toBeTruthy()

    act(() => recordNotification({ title: 'tablet stopped during startup', tone: 'danger' }))

    expect(await screen.findByText('tablet stopped during startup')).toBeTruthy()
    expect(screen.getByText('1 new')).toBeTruthy()
  })

  it.each([
    [2, 'Powiadomienia, 2 nieprzeczytane', '2 nowe'],
    [5, 'Powiadomienia, 5 nieprzeczytanych', '5 nowych']
  ])('counts %i unread notifications with the Polish plural', async (count, trigger, badge) => {
    for (let index = 0; index < count; index += 1) recordNotification({ title: `Run ${index}`, tone: 'info' })
    renderWithLocale(<NotificationBell popupPosition={navigationPopupPositions.sidebarEnd} />, 'pl')

    fireEvent.click(screen.getByRole('button', { name: trigger }))

    expect(await screen.findByText(badge)).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Dzisiaj' })).toBeTruthy()
  })
})
