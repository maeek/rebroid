import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import { redirect } from 'next/navigation'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { actionOk } from '@/shared/actions/action-result'
import { virtualMachineListQueryKey } from '@/shared/model/virtual-machines/query-keys'
import { applyStreamEvent } from '@/shared/model/virtual-machines/virtual-machine-cache'
import { machineSummary, virtualMachineHostStatus } from '@/test/orchestrator-fixtures'
import { useVirtualMachineActionRunner } from './use-virtual-machine-action-runner'
import type { VirtualMachineList, VirtualMachineSummary } from '@/shared/contracts/virtual-machines'

const mocks = vi.hoisted(() => ({
  start: vi.fn(),
  startMany: vi.fn(),
  resume: vi.fn(),
  shutdown: vi.fn(),
  shutdownMany: vi.fn(),
  forceOff: vi.fn(),
  pause: vi.fn(),
  reboot: vi.fn(),
  reset: vi.fn(),
  autostart: vi.fn(),
  details: vi.fn(),
  setUp: vi.fn(),
  layout: vi.fn(),
  toast: vi.fn(),
  summary: vi.fn()
}))

vi.mock('@/lib/http/force-off-virtual-machine', () => ({ forceOffVirtualMachine: mocks.forceOff }))
vi.mock('@/server/orchestrator/virtual-machines/actions/machine-actions', () => ({
  startVirtualMachineAction: mocks.start,
  startVirtualMachinesAction: mocks.startMany,
  resumeVirtualMachineAction: mocks.resume,
  shutdownVirtualMachineAction: mocks.shutdown,
  shutdownVirtualMachinesAction: mocks.shutdownMany,
  pauseVirtualMachineAction: mocks.pause,
  rebootVirtualMachineAction: mocks.reboot,
  resetVirtualMachineAction: mocks.reset,
  setVirtualMachineAutostartAction: mocks.autostart,
  updateVirtualMachineDetailsAction: mocks.details,
  setUpVirtualMachineConsoleAction: mocks.setUp,
  setVirtualMachineKeyboardLayoutAction: mocks.layout
}))
vi.mock('@/hooks/use-toast', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/use-toast')>()),
  toast: mocks.summary,
  toastFailure: mocks.toast
}))

const target = { hostId: 'lab-1', uuid: '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01' }
const host = virtualMachineHostStatus()
const summary = (state: VirtualMachineSummary['state'], uuid = target.uuid) => machineSummary({ uuid, state })
const other = '0a1b2c3d-0000-4000-8000-000000000002'

let client: QueryClient
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
)
const machines = () => client.getQueryData<VirtualMachineList>(virtualMachineListQueryKey)?.machines

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData<VirtualMachineList>(virtualMachineListQueryKey, {
    hosts: [host],
    machines: [summary('shutoff'), summary('running', other)]
  })
})

const runShutdown = async (
  result: ReturnType<typeof renderHook<ReturnType<typeof useVirtualMachineActionRunner>, unknown>>['result']
) => {
  mocks.shutdown.mockResolvedValue(actionOk({ host, machine: summary('running') }))
  await act(async () => {
    await result.current.run(target, 'shutdown')
  })
}

describe('several machines at once', () => {
  const second = { ...target, uuid: other }
  const accepted = (uuid = target.uuid) => actionOk({ host, machine: summary('running', uuid) })
  /** A bulk request that answers when the test says so. */
  const hold = (action: typeof mocks.startMany) => {
    const request = Promise.withResolvers<unknown>()
    action.mockReturnValueOnce(request.promise)
    return request
  }

  it('keeps what the stream reported while the request ran, and applies the other answers', async () => {
    const request = hold(mocks.shutdownMany)
    const { result } = renderHook(() => useVirtualMachineActionRunner(), { wrapper })
    client.setQueryData<VirtualMachineList>(virtualMachineListQueryKey, {
      hosts: [host],
      machines: [summary('running'), summary('paused', other)]
    })
    let pending: Promise<unknown> = Promise.resolve()
    act(() => {
      pending = result.current.runMany([target, second], 'shutdown')
    })
    act(() => {
      applyStreamEvent(client, { kind: 'host', host: { ...host, stale: true } })
      applyStreamEvent(client, { kind: 'machine', machine: summary('shutoff') })
    })
    await act(async () => {
      request.resolve(actionOk([accepted(), accepted(other)]))
      await pending
    })
    expect(machines()?.map(machine => machine.state)).toEqual(['shutoff', 'running'])
    expect(client.getQueryData<VirtualMachineList>(virtualMachineListQueryKey)?.hosts[0]?.stale).toBe(true)
    expect(result.current.shutdownInFlight(target)).toBe(false)
    expect(result.current.shutdownInFlight(second)).toBe(true)
  })

  it('frees the machines when the server redirects', async () => {
    mocks.startMany.mockImplementation(async () => redirect('/login'))
    const { result } = renderHook(() => useVirtualMachineActionRunner(), { wrapper })
    await act(async () => {
      await expect(result.current.runMany([target, second], 'start')).rejects.toThrow('NEXT_REDIRECT')
    })
    expect(result.current.pending(target)).toBeUndefined()
    expect(mocks.summary).not.toHaveBeenCalled()
  })
})

describe('shutdown in flight', () => {
  it('ends when another action replaces the shutdown', async () => {
    const { result } = renderHook(() => useVirtualMachineActionRunner(), { wrapper })
    await runShutdown(result)
    mocks.forceOff.mockResolvedValue(actionOk({ host, machine: summary('shutoff') }))
    await act(async () => {
      await result.current.run(target, 'force-off')
    })
    expect(result.current.shutdownInFlight(target)).toBe(false)
  })
})
