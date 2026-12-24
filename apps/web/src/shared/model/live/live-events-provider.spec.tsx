import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getBff, sendBff } from '@/lib/http/bff'
import { ActionResultError } from '@/shared/actions/action-result'
import { virtualMachineListQueryKey } from '../virtual-machines/query-keys'
import { consoleAutomationQueryKey } from '../virtual-machines/virtual-machine-cache'
import { LiveEventsProvider, useStreamLive, useStreamStatus, useTopicChange } from './live-events-provider'
import type { LiveEvent } from '@/shared/contracts/live-events'
import type { VirtualMachineList } from '@/shared/contracts/virtual-machines'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), sendBff: vi.fn() }))

class FakeSocket {
  static instances: FakeSocket[] = []
  onmessage: ((message: { data: string }) => void) | null = null
  onerror: (() => void) | null = null
  onclose: ((event: { code: number }) => void) | null = null
  closed = false
  send = vi.fn()
  constructor(readonly url: string) {
    FakeSocket.instances.push(this)
  }
  close() {
    this.closed = true
  }
  receive(frame: object) {
    this.onmessage?.({ data: JSON.stringify(frame) })
  }
  ready(...events: LiveEvent[]) {
    this.receive({ type: 'ready' })
    for (const event of events) this.event(event)
  }
  event(event: LiveEvent) {
    this.receive({ type: 'event', event })
  }
}

const Live = () => (
  <>
    <p data-testid='live'>{String(useStreamLive())}</p>
    <p data-testid='status'>{useStreamStatus()}</p>
  </>
)
const flush = () => act(() => vi.advanceTimersByTimeAsync(0))

const host = {
  hostId: 'a',
  name: 'a',
  kind: 'local',
  state: 'connected',
  available: true,
  stale: false,
  refreshedAt: null
} as const
const machine = { hostId: 'a', uuid: '1', name: 'vm' } as VirtualMachineList['machines'][number]
const second = { hostId: 'a', uuid: '2', name: 'vm 2' } as VirtualMachineList['machines'][number]
const held = { automation: 'active', viewerInput: 'block' } as const
const snapshot: LiveEvent = {
  kind: 'snapshot',
  hosts: [host],
  machines: [machine],
  consoles: [{ hostId: 'a', uuid: '1', console: held }]
}

let client: QueryClient
const tree = (enabled?: boolean) => (
  <QueryClientProvider client={client}>
    <LiveEventsProvider enabled={enabled}>
      <Live />
    </LiveEventsProvider>
  </QueryClientProvider>
)

beforeEach(() => {
  vi.useFakeTimers()
  FakeSocket.instances = []
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  vi.stubGlobal('WebSocket', FakeSocket)
  vi.mocked(sendBff).mockResolvedValue({ streamUrl: 'wss://rebroid.test/ws?token=t', token: 't' })
})

afterEach(() => {
  client.clear()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

it('mints through the BFF, applies the snapshot and patches the cache', async () => {
  render(tree())
  await flush()
  expect(sendBff).toHaveBeenCalledWith('/api/bff/events', {}, 'POST', expect.any(AbortSignal))
  expect(screen.getByTestId('live')).toHaveTextContent('false')
  const socket = FakeSocket.instances[0]!

  act(() => socket.ready(snapshot))
  expect(screen.getByTestId('live')).toHaveTextContent('true')
  expect(client.getQueryData(virtualMachineListQueryKey)).toEqual({ hosts: [host], machines: [machine] })
  expect(client.getQueryData(consoleAutomationQueryKey)).toEqual({ 'a/1': held })

  const idle = { automation: 'idle', viewerInput: 'allow' } as const
  act(() => {
    socket.event({ kind: 'host', host: { ...host, stale: true } })
    socket.event({ kind: 'console', hostId: 'a', uuid: '1', console: idle })
  })
  expect(client.getQueryData<VirtualMachineList>(virtualMachineListQueryKey)?.hosts[0]?.stale).toBe(true)
  expect(client.getQueryData(consoleAutomationQueryKey)).toEqual({ 'a/1': idle })
})

it('is live without a snapshot, for an account or a console without virtual machines', async () => {
  render(tree())
  await flush()
  act(() => FakeSocket.instances[0]!.ready())
  expect(screen.getByTestId('live')).toHaveTextContent('true')
  expect(client.getQueryData(virtualMachineListQueryKey)).toBeUndefined()
})

it('has containers read again on their events, and leaves the machine list alone', async () => {
  const containers = vi.fn()
  const machines = vi.fn()
  const Listener = () => {
    useTopicChange('container-workspaces', containers)
    useTopicChange('virtual-machines', machines)
    return null
  }
  render(
    <QueryClientProvider client={client}>
      <LiveEventsProvider>
        <Listener />
      </LiveEventsProvider>
    </QueryClientProvider>
  )
  await flush()
  act(() => FakeSocket.instances[0]!.ready(snapshot))
  containers.mockClear()
  machines.mockClear()

  act(() => {
    FakeSocket.instances[0]!.event({ kind: 'container-workspaces', workspaces: [] })
    FakeSocket.instances[0]!.event({ kind: 'container-workspace-removed', id: 'w' })
  })
  expect(containers).toHaveBeenCalledTimes(2)
  expect(machines).not.toHaveBeenCalled()
  expect(client.getQueryData(virtualMachineListQueryKey)).toEqual({ hosts: [host], machines: [machine] })
})

it('takes the list from a reconnect’s snapshot without reading it again', async () => {
  render(tree())
  await flush()
  act(() => FakeSocket.instances[0]!.ready({ kind: 'snapshot', hosts: [], machines: [] }))

  await act(() => vi.advanceTimersByTimeAsync(3_000))
  act(() => FakeSocket.instances[0]!.onclose?.({ code: 1006 }))
  expect(screen.getByTestId('live')).toHaveTextContent('false')
  await flush()
  act(() => FakeSocket.instances[1]!.ready(snapshot))
  await flush()
  expect(getBff).not.toHaveBeenCalled()
  expect(client.getQueryData<VirtualMachineList>(virtualMachineListQueryKey)?.machines).toEqual([machine])
})

it('keeps the whole list for as long as it is live, though no page uses it', async () => {
  render(tree())
  await flush()
  const socket = FakeSocket.instances[0]!
  act(() => socket.ready(snapshot))

  for (let minute = 0; minute < 6; minute += 1) {
    for (let beat = 0; beat < 4; beat += 1) {
      await act(() => vi.advanceTimersByTimeAsync(15_000))
      act(() => socket.receive({ type: 'heartbeat', at: 'now' }))
    }
  }
  act(() => socket.event({ kind: 'machine', machine: second }))

  expect(client.getQueryData<VirtualMachineList>(virtualMachineListQueryKey)?.machines).toEqual([machine, second])
  expect(client.getQueryData(consoleAutomationQueryKey)).toEqual({ 'a/1': held })
  expect(FakeSocket.instances).toHaveLength(1)
})

it('lets an unused list go once it is no longer live', async () => {
  const { unmount } = render(tree())
  await flush()
  act(() => FakeSocket.instances[0]!.ready(snapshot))
  unmount()
  expect(FakeSocket.instances[0]?.closed).toBe(true)

  await vi.advanceTimersByTimeAsync(6 * 60_000)
  expect(client.getQueryData(virtualMachineListQueryKey)).toBeUndefined()
})

it('opens no stream while disabled, and ends it when it becomes so', async () => {
  const { rerender } = render(tree(false))
  await flush()
  expect(sendBff).not.toHaveBeenCalled()
  expect(screen.getByTestId('live')).toHaveTextContent('false')

  rerender(tree(true))
  await flush()
  act(() => FakeSocket.instances[0]!.ready())
  expect(screen.getByTestId('live')).toHaveTextContent('true')

  rerender(tree(false))
  expect(FakeSocket.instances[0]?.closed).toBe(true)
  expect(screen.getByTestId('live')).toHaveTextContent('false')

  // The next stream is not live before it says so.
  rerender(tree(true))
  await flush()
  expect(screen.getByTestId('live')).toHaveTextContent('false')
})

it('says that it stopped when a renewal is refused', async () => {
  render(tree())
  await flush()
  act(() => FakeSocket.instances[0]!.ready())
  expect(screen.getByTestId('status')).toHaveTextContent('live')

  vi.mocked(sendBff).mockRejectedValue(
    new ActionResultError({ code: 'unauthenticated', message: 'Sign in', requestId: 'r', status: 401 })
  )
  await act(() => vi.advanceTimersByTimeAsync(44_000))
  act(() => FakeSocket.instances[0]!.receive({ type: 'heartbeat', at: 'now' }))
  await act(() => vi.advanceTimersByTimeAsync(1_000))
  expect(screen.getByTestId('status')).toHaveTextContent('stopped')
  expect(screen.getByTestId('live')).toHaveTextContent('false')
})

it('gives up a token request without an answer and asks again', async () => {
  vi.useRealTimers()
  const timeout = new AbortController()
  vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timeout.signal)
  vi.mocked(sendBff).mockImplementationOnce(
    (_url, _body, _method, signal) =>
      new Promise((_, reject) => {
        signal?.addEventListener('abort', () => reject(signal.reason as Error))
      })
  )
  render(tree())
  timeout.abort(new DOMException('Timed out', 'TimeoutError'))
  await vi.waitFor(() => expect(sendBff).toHaveBeenCalledTimes(2), { timeout: 3_000 })
})

it('is not live outside a provider', () => {
  render(<Live />)
  expect(screen.getByTestId('live')).toHaveTextContent('false')
})
