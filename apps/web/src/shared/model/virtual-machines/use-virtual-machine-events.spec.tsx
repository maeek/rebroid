import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getBff, sendBff } from '@/lib/http/bff'
import { virtualMachineListQueryKey } from './query-keys'
import { useVirtualMachineEvents, VirtualMachineEventsProvider } from './use-virtual-machine-events'
import { consoleAutomationQueryKey } from './virtual-machine-cache'
import type { VirtualMachineList, VirtualMachineStreamEvent } from '@/shared/contracts/virtual-machines'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), sendBff: vi.fn() }))

class FakeSocket {
  static instances: FakeSocket[] = []
  onmessage: ((message: { data: string }) => void) | null = null
  onerror: (() => void) | null = null
  onclose: ((event: { code: number }) => void) | null = null
  closed = false
  constructor(readonly url: string) {
    FakeSocket.instances.push(this)
  }
  close() {
    this.closed = true
  }
  send(event: VirtualMachineStreamEvent) {
    this.onmessage?.({ data: JSON.stringify({ type: 'event', event }) })
  }
}

const Status = () => <p data-testid='status'>{useVirtualMachineEvents().status}</p>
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

let client: QueryClient
const renderProvider = (children = <Status />) =>
  render(
    <QueryClientProvider client={client}>
      <VirtualMachineEventsProvider>{children}</VirtualMachineEventsProvider>
    </QueryClientProvider>
  )

beforeEach(() => {
  vi.useFakeTimers()
  FakeSocket.instances = []
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  vi.stubGlobal('WebSocket', FakeSocket)
  vi.mocked(sendBff).mockResolvedValue({ streamUrl: 'wss://rebroid.test/ws?token=t', token: 't' })
  vi.mocked(getBff).mockResolvedValue({ hosts: [host], machines: [machine] })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

it('mints through the BFF, applies the snapshot and patches the cache', async () => {
  renderProvider()
  await flush()
  expect(sendBff).toHaveBeenCalledWith('/api/bff/virtual-machines/events', {}, 'POST', expect.any(AbortSignal))
  expect(screen.getByTestId('status')).toHaveTextContent('connecting')
  const socket = FakeSocket.instances[0]!

  act(() => {
    socket.send({
      kind: 'snapshot',
      hosts: [host],
      machines: [machine],
      consoles: [{ hostId: 'a', uuid: '1', console: { automation: 'active', viewerInput: 'block' } }]
    })
  })
  expect(screen.getByTestId('status')).toHaveTextContent('live')
  expect(client.getQueryData(virtualMachineListQueryKey)).toEqual({ hosts: [host], machines: [machine] })
  expect(client.getQueryData(consoleAutomationQueryKey)).toEqual({
    'a/1': { automation: 'active', viewerInput: 'block' }
  })

  act(() => {
    socket.send({ kind: 'host', host: { ...host, stale: true } })
    socket.send({ kind: 'console', hostId: 'a', uuid: '1', console: { automation: 'idle', viewerInput: 'allow' } })
  })
  expect(client.getQueryData<VirtualMachineList>(virtualMachineListQueryKey)?.hosts[0]?.stale).toBe(true)
  expect(client.getQueryData(consoleAutomationQueryKey)).toEqual({
    'a/1': { automation: 'idle', viewerInput: 'allow' }
  })
})

it('takes the list from a reconnect’s snapshot without reading it again', async () => {
  renderProvider()
  await flush()
  FakeSocket.instances[0]!.send({ kind: 'snapshot', hosts: [], machines: [] })
  expect(getBff).not.toHaveBeenCalled()

  await act(() => vi.advanceTimersByTimeAsync(3_000))
  act(() => FakeSocket.instances[0]!.onclose?.({ code: 1006 }))
  await flush()
  act(() => FakeSocket.instances[1]!.send({ kind: 'snapshot', hosts: [], machines: [machine] }))
  await flush()
  expect(getBff).not.toHaveBeenCalled()
  expect(client.getQueryData<VirtualMachineList>(virtualMachineListQueryKey)?.machines).toEqual([machine])
})

it('holds one subscription when providers nest, and closes it on unmount', async () => {
  const { unmount } = renderProvider(
    <VirtualMachineEventsProvider>
      <Status />
    </VirtualMachineEventsProvider>
  )
  await flush()
  expect(FakeSocket.instances).toHaveLength(1)
  unmount()
  expect(FakeSocket.instances[0]?.closed).toBe(true)
})

it('does not subscribe while disabled', async () => {
  render(
    <QueryClientProvider client={client}>
      <VirtualMachineEventsProvider enabled={false}>
        <Status />
      </VirtualMachineEventsProvider>
    </QueryClientProvider>
  )
  await flush()
  expect(sendBff).not.toHaveBeenCalled()
  expect(screen.getByTestId('status')).toHaveTextContent('stopped')
})

it('needs a provider', () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  expect(() => render(<Status />)).toThrow(/Provider/)
})
