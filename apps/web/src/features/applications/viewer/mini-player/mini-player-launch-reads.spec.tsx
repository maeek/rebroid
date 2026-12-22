import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { useStreamLive } from '@/shared/model/live/live-events-provider'
import { requestMiniPlayer } from '@/shared/model/mini-player-request'
import { MiniPlayerLauncher } from './mini-player-launcher'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/shared/model/live/live-events-provider', () => ({ useStreamLive: vi.fn() }))
vi.mock('@/features/applications/domain/app-mapper', () => ({
  mapAndroidApplicationToAppDefinition: (app: { status: { currentStatus: string } }) => ({
    id: 'phone',
    status: app.status.currentStatus
  })
}))
vi.mock('@/features/applications/viewer/display/display-viewer-embed', () => ({
  DisplayViewerEmbed: () => <div data-testid='hidden-viewer' />
}))

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

beforeEach(() => void vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

it.each([false, true])('reads a starting device until it runs, and not after that (stream: %s)', async live => {
  vi.mocked(useStreamLive).mockReturnValue(live)
  vi.mocked(getBff)
    .mockReset()
    .mockResolvedValue({ status: { currentStatus: 'provisioning' } })
  const client = new QueryClient()
  render(
    <QueryClientProvider client={client}>
      <MiniPlayerLauncher
        pinnedAppId={undefined}
        pin={vi.fn()}
        closePinned={vi.fn()}
      />
    </QueryClientProvider>
  )
  act(() => void requestMiniPlayer({ kind: 'managed', id: 'phone' }))
  await wait(0)
  expect(getBff).toHaveBeenCalledOnce()

  vi.mocked(getBff).mockResolvedValue({ status: { currentStatus: 'running' } })
  if (live) await act(() => client.invalidateQueries())
  else await wait(2_000)
  await wait(1)
  expect(getBff).toHaveBeenCalledTimes(2)
  expect(screen.getByTestId('hidden-viewer')).toBeInTheDocument()

  await act(() => client.invalidateQueries())
  await wait(10_000)
  expect(getBff).toHaveBeenCalledTimes(2)
})
