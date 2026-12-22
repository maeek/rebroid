import { renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { useStreamLive } from '@/shared/model/live/live-events-provider'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { useLiveHosts } from './use-live-hosts'
import type { VirtualMachineHost } from '@/shared/contracts/virtual-machines'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/shared/model/live/live-events-provider', () => ({ useStreamLive: vi.fn() }))

const host = { id: 'lab', name: 'Lab', kind: 'agent', state: { state: 'connected' } } as unknown as VirtualMachineHost
const hostReads = () => vi.mocked(getBff).mock.calls.filter(([url]) => url === '/api/bff/virtual-machines/hosts').length

beforeEach(() => {
  vi.useFakeTimers()
  vi.mocked(getBff).mockImplementation(url =>
    Promise.resolve(url.endsWith('/hosts') ? [host] : { hosts: [{ hostId: 'lab', state: 'connected' }], machines: [] })
  )
})

afterEach(() => {
  vi.useRealTimers()
})

it.each([
  ['the stream is live', true, true, 0],
  ['the stream is down', false, true, 2],
  ['the feature is off, though the stream is live', true, false, 2]
])('reads the hosts on a timer only when nothing reports their changes: %s', async (_, live, featureEnabled, reads) => {
  vi.mocked(useStreamLive).mockReturnValue(live)
  renderHook(() => useLiveHosts([host], featureEnabled), { wrapper: QueryClientWrapper })
  await vi.advanceTimersByTimeAsync(0)
  vi.mocked(getBff).mockClear()

  await vi.advanceTimersByTimeAsync(30_000)
  expect(hostReads()).toBe(reads)
})
