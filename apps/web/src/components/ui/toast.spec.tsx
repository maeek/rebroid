import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { ActionResultError } from '@/shared/actions/action-result'
import { resetNotificationInbox, useNotificationInbox } from '@/shared/model/notifications/notification-inbox'
import { Toaster } from './toaster'

describe('Toast', () => {
  it('coalesces identical notices and keeps dismissal available', async () => {
    render(<Toaster />)
    act(() => {
      toast({ title: 'Connection unavailable', variant: 'danger', timeout: 0 })
      toast({ title: 'Connection unavailable', variant: 'danger', timeout: 0 })
    })
    expect(screen.getAllByText('Connection unavailable')).toHaveLength(1)
    const close = await screen.findByRole('button', { name: 'Close' })
    fireEvent.click(close)
  })

  it('leads a failure with its translated kind, keeps the server message below and the reference on demand', () => {
    const { result } = renderHook(() => useFailureText())
    render(<Toaster />)
    act(() => {
      result.current.toast(
        'Could not stop app',
        new ActionResultError({ code: 'conflict', message: 'This app is being removed.', requestId: 'req-42' }),
        { timeout: 0 }
      )
    })
    expect(screen.getByText('Could not stop app')).toBeTruthy()
    expect(screen.getByText('It changed or is in use. Refresh and try again.')).toBeTruthy()
    expect(screen.getByText('This app is being removed.')).toBeTruthy()
    expect(screen.getByText('Reference: req-42')).not.toBeVisible()

    fireEvent.click(screen.getByText('Error details'))

    expect(screen.getByText('Code: conflict')).toBeVisible()
    expect(screen.getByText('Reference: req-42')).toBeVisible()
  })

  it('leaves out the details disclosure when a failure has no code or reference', () => {
    render(<Toaster />)
    act(() => {
      toast({ title: 'Could not test', description: 'Unreachable.', variant: 'danger', timeout: 0 })
    })
    expect(screen.getByText('Unreachable.')).toBeTruthy()
    expect(screen.queryByText('Error details')).toBeNull()
  })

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

  it('shows inside the element that fills the screen, which would cover it', () => {
    render(
      <>
        <section aria-label='Player' />
        <Toaster />
      </>
    )
    const player = screen.getByRole('region', { name: 'Player' })
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: player })
    try {
      fireEvent(document, new Event('fullscreenchange'))
      act(() => {
        toast({ title: 'Shown over the player', timeout: 0 })
      })
      expect(within(player).getByText('Shown over the player')).toBeInTheDocument()
    } finally {
      Reflect.deleteProperty(document, 'fullscreenElement')
      fireEvent(document, new Event('fullscreenchange'))
    }
  })

  it('runs its action and closes', async () => {
    render(<Toaster />)
    const onClick = vi.fn()
    act(() => {
      toast({ title: 'Image ready', action: { label: 'View image', onClick } })
    })

    fireEvent.click(screen.getByRole('button', { name: 'View image' }))
    expect(onClick).toHaveBeenCalledOnce()
    await waitFor(() => expect(screen.queryByText('Image ready')).toBeNull())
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
