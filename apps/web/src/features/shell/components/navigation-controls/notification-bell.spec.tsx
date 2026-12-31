// @vitest-environment jsdom

import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { recordNotification, resetNotificationInbox } from '@/shared/model/notifications/notification-inbox'
import { WithQueries } from '@/test/with-queries'
import { NotificationBell } from './notification-bell'
import { navigationPopupPositions } from './popup-position'

describe('NotificationBell', () => {
  beforeEach(() => {
    window.sessionStorage.clear()
    resetNotificationInbox()
  })

  afterEach(() => {
    window.sessionStorage.clear()
    resetNotificationInbox()
  })

  const bell = (
    <WithQueries>
      <NotificationBell
        withJobs={false}
        popupPosition={navigationPopupPositions.beside}
      />
    </WithQueries>
  )
  const renderBell = () => render(bell)

  it('clears the inbox into the empty state', async () => {
    recordNotification({ title: 'APK added to the library', tone: 'info' })
    renderBell()

    fireEvent.click(screen.getByRole('button', { name: 'Notifications, 1 unread' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Clear all' }))

    expect(await screen.findByText("You're all caught up")).toBeTruthy()
    expect(screen.queryByText('APK added to the library')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Clear all' })).toBeNull()
  })
})
