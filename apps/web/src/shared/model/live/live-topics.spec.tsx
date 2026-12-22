import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { act, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { sendBff } from '@/lib/http/bff'
import { LiveEventsProvider, useTopicChange } from './live-events-provider'
import { useLiveQueryOptions } from './use-live-query-options'
import type { LiveTopic } from '@/shared/contracts/live-events'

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
const ready = () => receive({ type: 'ready' })
const changed = (topic: string) => receive({ type: 'changed', topic })
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const setVisibility = (state: 'hidden' | 'visible') =>
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state)

let client: QueryClient
const reads = vi.fn<(name: string) => Promise<string>>()
const readsOf = (name: string) => reads.mock.calls.filter(([read]) => read === name).length

const Reader = ({ name, topics }: { name: string; topics?: LiveTopic[] }) => {
  const live = useLiveQueryOptions(topics ?? [], 5_000)
  useQuery({ queryKey: [name], queryFn: () => reads(name), ...(topics && live) })
  return null
}
const Listener = ({ topic, onChange }: { topic: LiveTopic; onChange: () => void }) => {
  useTopicChange(topic, onChange)
  return null
}
const open = async (children: React.ReactNode) => {
  const tree = (content: React.ReactNode) => (
    <QueryClientProvider client={client}>
      <LiveEventsProvider>{content}</LiveEventsProvider>
    </QueryClientProvider>
  )
  const view = render(tree(children))
  await wait(0)
  return { ...view, show: (content: React.ReactNode) => view.rerender(tree(content)) }
}
/** Live, with the reads of the connect itself out of the way. */
const openLive = async (children: React.ReactNode) => {
  const view = await open(children)
  await ready()
  await wait(2_000)
  reads.mockClear()
  return view
}

beforeEach(() => {
  vi.useFakeTimers()
  sockets.length = 0
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  vi.stubGlobal('WebSocket', FakeSocket)
  vi.mocked(sendBff).mockResolvedValue({ streamUrl: 'wss://rebroid.test/ws?token=t', token: 't' })
  reads.mockReset().mockResolvedValue('answer')
})

afterEach(() => {
  client.clear()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('reads the queries of a topic at once, then at most every two seconds', async () => {
  await openLive(
    <>
      <Reader
        name='restore'
        topics={['restore']}
      />
      <Reader
        name='features'
        topics={['features']}
      />
      <Reader name='other' />
    </>
  )

  await changed('restore')
  expect(reads.mock.calls).toEqual([['restore']])
  for (let change = 0; change < 5; change += 1) await changed('restore')
  await wait(1_999)
  expect(readsOf('restore')).toBe(1)
  await wait(1)
  expect(readsOf('restore')).toBe(2)

  // Another topic does not wait for this one, and one nobody asked for does nothing.
  await changed('features')
  await changed('something-new')
  expect(readsOf('features')).toBe(1)
  await wait(10_000)
  expect(readsOf('restore')).toBe(2)
  expect(readsOf('other')).toBe(0)
})

it('does not hold a query back behind a slow read of another one on the topic', async () => {
  await openLive(
    <>
      <Reader
        name='slow'
        topics={['devices']}
      />
      <Reader
        name='fast'
        topics={['devices', 'virtual-machines']}
      />
    </>
  )
  const slow = Promise.withResolvers<string>()
  reads.mockImplementation(name => (name === 'slow' ? slow.promise : Promise.resolve('answer')))

  await changed('devices')
  await changed('devices')
  await wait(2_000)
  expect(readsOf('fast')).toBe(2)
  await wait(6_000)
  expect(readsOf('slow')).toBe(1)
  slow.resolve('answer')
  await wait(0)
  expect(readsOf('slow')).toBe(2)
})

it('reads every topic once when the stream is ready, the first time and again after it dropped', async () => {
  const heard = vi.fn()
  await open(
    <>
      <Reader
        name='restore'
        topics={['restore']}
      />
      <Reader
        name='both'
        topics={['restore', 'virtual-machines']}
      />
      <Reader name='other' />
      <Listener
        topic='features'
        onChange={heard}
      />
    </>
  )
  reads.mockClear()
  await ready()
  expect(reads.mock.calls.flat().sort()).toEqual(['both', 'restore'])
  expect(heard).toHaveBeenCalledTimes(1)

  await wait(3_000)
  await act(async () => sockets[0]?.onclose?.({ code: 1006 }))
  reads.mockClear()
  await ready()
  expect(sockets).toHaveLength(2)
  expect(reads.mock.calls.flat().sort()).toEqual(['both', 'restore'])
  expect(heard).toHaveBeenCalledTimes(2)
})

it('repeats a first read that a change overtook', async () => {
  await openLive(null).then(async ({ show }) => {
    const first = Promise.withResolvers<string>()
    reads.mockReturnValueOnce(first.promise).mockResolvedValue('new')
    show(
      <Reader
        name='restore'
        topics={['restore']}
      />
    )
    await wait(0)
    await changed('restore')
    expect(readsOf('restore')).toBe(1)
    first.resolve('old')
    await wait(0)
    expect(readsOf('restore')).toBe(2)
    expect(client.getQueryData(['restore'])).toBe('new')
  })
})

it('only marks queries stale in a hidden tab', async () => {
  await openLive(
    <Reader
      name='restore'
      topics={['restore']}
    />
  )
  setVisibility('hidden')
  await changed('restore')
  await wait(2_000)
  expect(reads).not.toHaveBeenCalled()
  expect(client.getQueryState(['restore'])?.isInvalidated).toBe(true)

  setVisibility('visible')
  await act(async () => window.dispatchEvent(new Event('visibilitychange')))
  expect(readsOf('restore')).toBe(1)
})

it('polls once a minute while live and at the given interval when it no longer is', async () => {
  await open(
    <Reader
      name='restore'
      topics={['restore']}
    />
  )
  reads.mockClear()
  await wait(5_000)
  expect(readsOf('restore')).toBe(1)

  await ready()
  reads.mockClear()
  for (let beat = 0; beat < 4; beat += 1) {
    await wait(14_999)
    expect(readsOf('restore')).toBe(0)
    await receive({ type: 'heartbeat', at: 'now' })
  }
  await wait(4)
  expect(readsOf('restore')).toBe(1)

  reads.mockClear()
  vi.mocked(sendBff).mockRejectedValue(new Error('offline'))
  await act(async () => sockets[0]?.onclose?.({ code: 1006 }))
  await wait(10_000)
  expect(readsOf('restore')).toBe(2)
})

it('reads a live query on mount, though its answer is still new', async () => {
  const { show } = await openLive(
    <Reader
      name='restore'
      topics={['restore']}
    />
  )
  show(null)
  show(
    <Reader
      name='restore'
      topics={['restore']}
    />
  )
  await wait(0)
  expect(readsOf('restore')).toBe(1)
})

it('tells of machine events, but not of who controls a console', async () => {
  const heard = vi.fn()
  await openLive(
    <Listener
      topic='virtual-machines'
      onChange={heard}
    />
  )
  heard.mockClear()

  await receive({ type: 'event', event: { kind: 'console', hostId: 'a', uuid: '1' } })
  expect(heard).not.toHaveBeenCalled()
  await receive({ type: 'event', event: { kind: 'machine-removed', hostId: 'a', uuid: '1' } })
  expect(heard).toHaveBeenCalledTimes(1)
})

it('calls listeners for every change until they are gone, and reads nothing after the stream ended', async () => {
  const heard = vi.fn()
  const { show, unmount } = await openLive(
    <>
      <Listener
        topic='restore'
        onChange={heard}
      />
      <Reader
        name='restore'
        topics={['restore']}
      />
    </>
  )
  heard.mockClear()
  await changed('restore')
  await changed('restore')
  expect(heard).toHaveBeenCalledTimes(2)
  show(
    <Reader
      name='restore'
      topics={['restore']}
    />
  )
  await changed('restore')
  expect(heard).toHaveBeenCalledTimes(2)

  reads.mockClear()
  unmount()
  await wait(5_000)
  expect(reads).not.toHaveBeenCalled()
})
