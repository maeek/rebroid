import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { useStreamLive } from '@/shared/model/live/live-events-provider'
import { useRecentApps } from './platform-recent-apps'
import { usePlatformOperations } from './use-platform-operations'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/shared/model/live/live-events-provider', () => ({ useStreamLive: vi.fn() }))

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const open = async (hook: () => unknown, live: boolean) => {
  vi.mocked(useStreamLive).mockReturnValue(live)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  renderHook(hook, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    )
  })
  await wait(0)
  vi.mocked(getBff).mockClear()
  return client.getQueryCache().getAll()[0].meta
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.mocked(getBff).mockReset().mockResolvedValue([])
})
afterEach(() => vi.useRealTimers())

const runningApp = { id: 'app-1', kind: 'managed', canViewSnapshot: true, status: 'running', lifecycleStage: 'ready' }

it.each([
  ['once a minute while changes are announced', true, 60_000],
  ['every five seconds without them', false, 5_000]
])('reads the recent devices and machines %s', async (_, live, interval) => {
  vi.mocked(getBff).mockResolvedValue([runningApp])
  expect(await open(() => useRecentApps('owner'), live)).toEqual({
    topics: ['devices', 'virtual-machines', 'container-workspaces']
  })
  await wait(interval - 1)
  expect(getBff).not.toHaveBeenCalled()
  await wait(1)
  expect(getBff).toHaveBeenCalledOnce()
})

it.each([
  ['once a minute while changes are announced', true, 60_000],
  ['every half a minute without them', false, 30_000]
])('reads device health and workflow runs %s', async (_, live, interval) => {
  expect(await open(() => usePlatformOperations(true), live)).toEqual({ topics: ['devices', 'runs'] })
  await wait(interval - 1)
  expect(getBff).not.toHaveBeenCalled()
  await wait(1)
  expect(getBff).toHaveBeenCalledOnce()
})
