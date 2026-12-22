import { act, render } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { useStreamStatus } from '@/shared/model/live/live-events-provider'
import { SessionStatusMonitor } from './session-status-monitor'

vi.mock('@/shared/model/live/live-events-provider', () => ({ useStreamStatus: vi.fn() }))

beforeEach(() => {
  vi.mocked(useStreamStatus).mockReturnValue('connecting')
})

it('cancels an in-flight session check on unmount and coalesces focus events', () => {
  const fetch = vi.fn<typeof globalThis.fetch>(() => new Promise(() => {}))
  vi.stubGlobal('fetch', fetch)
  try {
    const { unmount } = render(<SessionStatusMonitor />)
    act(() => {
      window.dispatchEvent(new Event('focus'))
      window.dispatchEvent(new Event('focus'))
    })
    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, options] = fetch.mock.calls[0]
    expect(url).toBe('/api/auth/session-status')
    expect(options?.cache).toBe('no-store')
    const signal = options?.signal
    expect(signal?.aborted).toBe(false)
    unmount()
    expect(signal?.aborted).toBe(true)
  } finally {
    vi.unstubAllGlobals()
  }
})

it('checks every 15 seconds without a live stream, only on focus with one, and at once when it is refused', async () => {
  vi.useFakeTimers()
  const fetch = vi.fn<typeof globalThis.fetch>(() => Promise.resolve(new Response(null, { status: 204 })))
  vi.stubGlobal('fetch', fetch)
  try {
    const { rerender } = render(<SessionStatusMonitor />)
    expect(fetch).not.toHaveBeenCalled()
    await act(() => vi.advanceTimersByTimeAsync(15_000))
    expect(fetch).toHaveBeenCalledTimes(1)

    vi.mocked(useStreamStatus).mockReturnValue('live')
    rerender(<SessionStatusMonitor />)
    await act(() => vi.advanceTimersByTimeAsync(120_000))
    expect(fetch).toHaveBeenCalledTimes(1)
    await act(async () => window.dispatchEvent(new Event('focus')))
    expect(fetch).toHaveBeenCalledTimes(2)
    await act(async () => document.dispatchEvent(new Event('visibilitychange')))
    expect(fetch).toHaveBeenCalledTimes(3)
    fetch.mockClear()

    vi.mocked(useStreamStatus).mockReturnValue('reconnecting')
    rerender(<SessionStatusMonitor />)
    expect(fetch).not.toHaveBeenCalled()
    vi.mocked(useStreamStatus).mockReturnValue('stopped')
    rerender(<SessionStatusMonitor />)
    expect(fetch).toHaveBeenCalledTimes(1)
    await act(() => vi.advanceTimersByTimeAsync(15_000))
    expect(fetch).toHaveBeenCalledTimes(2)
  } finally {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  }
})
