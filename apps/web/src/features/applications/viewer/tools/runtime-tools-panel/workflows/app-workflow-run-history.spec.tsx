import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { useStreamLive } from '@/shared/model/live/live-events-provider'
import { AppWorkflowRunHistory } from './app-workflow-run-history'
import type { Route } from 'next'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/shared/model/live/live-events-provider', () => ({ useStreamLive: vi.fn() }))

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const run = (status: string) => ({
  id: 'run-12345',
  automationName: 'Inventory',
  status,
  trigger: 'manual',
  createdAt: '2026-12-10T10:00:00.000Z',
  startedAt: null,
  completedAt: null
})

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

it.each([
  ['once a minute while runs are announced', true, 'running', 60_000],
  ['every five seconds without a stream while one is active', false, 'running', 5_000],
  ['every fifteen seconds without a stream once all have ended', false, 'success', 15_000]
])('reads a device’s runs %s', async (_, live, status, interval) => {
  vi.mocked(useStreamLive).mockReturnValue(live)
  vi.mocked(getBff).mockResolvedValue({ items: [run(status)], total: 1 })
  const client = new QueryClient()
  render(
    <QueryClientProvider client={client}>
      <AppWorkflowRunHistory
        endpoint='/api/bff/devices/phone/workflow-runs'
        launch={null}
        href={() => '/' as Route}
        onOpen={vi.fn()}
      />
    </QueryClientProvider>
  )
  await wait(0)
  expect(screen.getAllByText('Inventory').length).toBeGreaterThan(0)
  // Not of the run itself: a step changes nothing in the list.
  expect(client.getQueryCache().getAll()[0].meta).toEqual({ topics: ['runs'] })
  vi.mocked(getBff).mockClear()
  await wait(interval - 1)
  expect(getBff).not.toHaveBeenCalled()
  await wait(1)
  expect(getBff).toHaveBeenCalledOnce()
})
