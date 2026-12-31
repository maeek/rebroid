import { act, render, renderHook, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { toast } from '@/hooks/use-toast'
import { resetNotificationInbox, useNotificationInbox } from '@/shared/model/notifications/notification-inbox'
import { Toaster } from './toaster'

describe('Toast', () => {
  it('keeps its identity when updated and dismissed', async () => {
    render(<Toaster />)
    let notice: ReturnType<typeof toast>
    act(() => {
      notice = toast({ title: 'Preparing', timeout: 0 })
    })
    act(() => {
      notice.update({ title: 'Ready', variant: 'success', timeout: 0 })
    })
    expect(screen.queryByText('Preparing')).toBeNull()
    expect(screen.getByText('Ready')).toBeTruthy()
    act(() => {
      notice.dismiss()
    })
    await waitFor(() => expect(screen.queryByText('Ready')).toBeNull())
  })

  it('records errors in the notification inbox once', () => {
    resetNotificationInbox()
    window.sessionStorage.clear()
    const { result } = renderHook(() => useNotificationInbox())
    act(() => {
      toast({ title: 'Could not stop the run', description: 'The device stopped responding.', variant: 'danger' })
      toast({ title: 'Could not stop the run', description: 'The device stopped responding.', variant: 'danger' })
      toast({ title: 'Saved', variant: 'success' })
    })

    expect(result.current.unread).toBe(1)
    expect(result.current.items[0]).toMatchObject({
      title: 'Could not stop the run',
      description: 'The device stopped responding.',
      tone: 'danger'
    })
  })
})
