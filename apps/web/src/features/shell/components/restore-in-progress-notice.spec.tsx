import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { useStreamLive } from '@/shared/model/live/live-events-provider'
import { RestoreInProgressNotice } from './restore-in-progress-notice'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/shared/model/live/live-events-provider', () => ({ useStreamLive: vi.fn() }))

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const show = async (polling = true) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const view = render(
    <QueryClientProvider client={client}>
      <RestoreInProgressNotice polling={polling} />
    </QueryClientProvider>
  )
  await wait(0)
  return view
}

describe('RestoreInProgressNotice', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.mocked(getBff).mockReset()
    vi.mocked(useStreamLive).mockReturnValue(false)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('warns every signed-in console while a restore stops devices and restarts Rebroid', async () => {
    vi.mocked(getBff).mockResolvedValueOnce({ state: 'quiescing' }).mockRejectedValue(new Error('offline'))
    await show()
    expect(getBff).toHaveBeenCalledWith('/api/bff/shell/restore-status', expect.any(AbortSignal))
    expect(screen.getByText('Rebroid is restoring a backup')).toBeInTheDocument()
    expect(screen.getByText(/signs everyone out/)).toBeInTheDocument()

    await wait(15_000)
    expect(getBff).toHaveBeenCalledTimes(2)
    expect(screen.getByText('Rebroid is restoring a backup')).toBeInTheDocument()
  })

  it.each([{ state: 'idle' }, { state: 'preflight' }])('stays out of the way for $state', async status => {
    vi.mocked(getBff).mockResolvedValue(status)
    const { container } = await show()
    expect(getBff).toHaveBeenCalled()
    expect(container).toBeEmptyDOMElement()
  })

  it('asks once a minute while changes are announced, and never when it should not', async () => {
    vi.mocked(getBff).mockResolvedValue({ state: 'idle' })
    vi.mocked(useStreamLive).mockReturnValue(true)
    const { unmount } = await show()
    await wait(59_999)
    expect(getBff).toHaveBeenCalledTimes(1)
    await wait(1)
    expect(getBff).toHaveBeenCalledTimes(2)
    unmount()

    vi.mocked(getBff).mockClear()
    await show(false)
    await wait(120_000)
    expect(getBff).not.toHaveBeenCalled()
  })
})
