import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getBff, sendBff } from '@/lib/http/bff'
import { LiveEventsProvider } from './live-events-provider'
import { useRunEventSubscription } from './use-run-event-subscription'
import type { AutomationRunEvent } from '@/shared/contracts/automation'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), sendBff: vi.fn() }))

const sockets: FakeSocket[] = []
class FakeSocket {
  onmessage: ((message: { data: string }) => void) | null = null
  onclose: ((event: { code: number }) => void) | null = null
  send = vi.fn()
  close = vi.fn()
  constructor() {
    sockets.push(this)
  }
}
const receive = (frame: object) => act(async () => sockets.at(-1)?.onmessage?.({ data: JSON.stringify(frame) }))
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const changed = (topic: string) => receive({ type: 'changed', topic })

const histories = new Map<string, AutomationRunEvent[]>()
const add = (runId: string, type: AutomationRunEvent['type']) => {
  const history = histories.get(runId) ?? []
  histories.set(runId, history)
  history.push({
    id: `${runId}-${history.length + 1}`,
    runId,
    sequence: history.length + 1,
    type
  } as AutomationRunEvent)
}

let received: string[]
const Follower = ({ runId }: { runId?: string }) => {
  useRunEventSubscription(runId, () => ({ onEvents: events => received.push(...events.map(({ id }) => id)) }))
  return null
}
const client = new QueryClient()
const tree = (runId?: string) => (
  <QueryClientProvider client={client}>
    <LiveEventsProvider>
      <Follower runId={runId} />
    </LiveEventsProvider>
  </QueryClientProvider>
)

beforeEach(() => {
  vi.useFakeTimers()
  sockets.length = 0
  histories.clear()
  received = []
  vi.stubGlobal('WebSocket', FakeSocket)
  vi.mocked(sendBff).mockResolvedValue({ streamUrl: 'wss://rebroid.test/ws?token=t', token: 't' })
  vi.mocked(getBff)
    .mockReset()
    .mockImplementation(path => {
      const url = new URL(path, 'http://web')
      const runId = url.pathname.split('/').at(-2) ?? ''
      const after = Number(url.searchParams.get('after'))
      const events = (histories.get(runId) ?? []).filter(({ sequence }) => sequence > after)
      return Promise.resolve({ events, nextAfter: null })
    })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('reads a run when the stream names it, in a hidden tab too, and once a minute otherwise', async () => {
  render(tree('a'))
  await wait(0)
  await receive({ type: 'ready' })
  await wait(1_000)
  vi.mocked(getBff).mockClear()
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')

  add('a', 'run.started')
  await changed('run:b')
  await changed('runs')
  expect(getBff).not.toHaveBeenCalled()
  await changed('run:a')
  expect(received).toEqual(['a-1'])

  vi.mocked(getBff).mockClear()
  for (let beat = 0; beat < 3; beat += 1) {
    await wait(14_000)
    await receive({ type: 'heartbeat', at: 'now' })
  }
  expect(getBff).not.toHaveBeenCalled()
  await wait(18_000)
  expect(getBff).toHaveBeenCalledTimes(1)
})

it('finishes a run that ended while the stream was down as soon as it is back', async () => {
  add('a', 'run.started')
  render(tree('a'))
  await wait(0)
  await receive({ type: 'ready' })
  await wait(3_000)
  await act(async () => sockets[0]?.onclose?.({ code: 1006 }))
  add('a', 'step.completed')
  add('a', 'run.completed')
  await receive({ type: 'ready' })
  expect(received).toEqual(['a-1', 'a-2', 'a-3'])

  vi.mocked(getBff).mockClear()
  await changed('run:a')
  await wait(120_000)
  expect(getBff).not.toHaveBeenCalled()
})

it('reads every five seconds without a stream', async () => {
  vi.mocked(sendBff).mockRejectedValue(new Error('blocked'))
  render(tree('a'))
  await wait(4_999)
  expect(getBff).toHaveBeenCalledTimes(1)
  add('a', 'run.failed')
  await wait(1)
  expect(received).toEqual(['a-1'])
  await wait(30_000)
  expect(getBff).toHaveBeenCalledTimes(2)
})

it('starts over for another run and stops without one', async () => {
  add('a', 'run.started')
  add('b', 'run.started')
  const { rerender } = render(tree('a'))
  await wait(0)
  rerender(tree('b'))
  await wait(0)
  expect(received).toEqual(['a-1', 'b-1'])
  rerender(tree())
  vi.mocked(getBff).mockClear()
  await wait(30_000)
  expect(getBff).not.toHaveBeenCalled()
})
