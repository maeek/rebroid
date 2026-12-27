import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import { redirect } from 'next/navigation'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { virtualMachineListQueryKey } from '@/shared/model/virtual-machines/query-keys'
import { applyStreamEvent } from '@/shared/model/virtual-machines/virtual-machine-cache'
import { shutdownInFlightTimeoutMs, useVirtualMachineActionRunner } from './use-virtual-machine-action-runner'
import type { VirtualMachineList } from '@/shared/contracts/virtual-machines'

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
const host = {
  hostId: 'lab-1',
  name: 'Lab',
  kind: 'agent',
  state: 'connected',
  available: true,
  stale: false,
  refreshedAt: null
} as const
const summary = (state: string, uuid = target.uuid) =>
  ({
    hostId: 'lab-1',
    uuid,
    name: 'build',
    state,
    stateReason: 'booted',
    vcpus: 2,
    memoryBytes: 1024,
    firmware: null,
    osIcon: null,
    autostart: false,
    persistent: true,
    ownerUserId: 'user-1',
    tags: [],
    note: '',
    displayName: null,
    icon: null
  }) as unknown as VirtualMachineList['machines'][number]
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
afterEach(() => vi.useRealTimers())

const runShutdown = async (
  result: ReturnType<typeof renderHook<ReturnType<typeof useVirtualMachineActionRunner>, unknown>>['result']
) => {
  mocks.shutdown.mockResolvedValue(actionOk({ host, machine: summary('running') }))
  await act(async () => {
    await result.current.run(target, 'shutdown')
  })
}

describe('lifecycle results', () => {
  it('replaces the cached summary with the one the action returns', async () => {
    mocks.start.mockResolvedValue(actionOk({ host, machine: summary('running') }))
    const { result } = renderHook(() => useVirtualMachineActionRunner(), { wrapper })
    await act(async () => {
      await result.current.run(target, 'start')
    })
    expect(mocks.start).toHaveBeenCalledWith(target.hostId, target.uuid)
    expect(machines()?.map(machine => machine.state)).toEqual(['running', 'running'])
  })

  it('reports what a machine is busy with until the action returns', async () => {
    let finish: (value: unknown) => void = () => undefined
    mocks.reboot.mockReturnValue(new Promise(resolve => (finish = resolve)))
    const { result } = renderHook(() => useVirtualMachineActionRunner(), { wrapper })
    let pending: Promise<unknown> = Promise.resolve()
    act(() => {
      pending = result.current.run(target, 'reboot')
    })
    expect(result.current.pending(target)).toBe('reboot')
    expect(result.current.pending({ ...target, uuid: other })).toBeUndefined()
    await act(async () => {
      finish(actionOk({ host, machine: summary('running') }))
      await pending
    })
    expect(result.current.pending(target)).toBeUndefined()
  })

  it('leaves the cache alone and shows a toast when an action fails', async () => {
    mocks.start.mockResolvedValue(
      actionError({ message: 'Open machine limit reached.', code: 'conflict', status: 409 }, 'request-1')
    )
    const { result } = renderHook(() => useVirtualMachineActionRunner(), { wrapper })
    let outcome: Awaited<ReturnType<typeof result.current.run>> | undefined
    await act(async () => {
      outcome = await result.current.run(target, 'start')
    })
    expect(outcome?.ok).toBe(false)
    expect(machines()?.[0]?.state).toBe('shutoff')
    expect(mocks.toast).toHaveBeenCalledWith(
      expect.anything(),
      'Could not start the machine',
      expect.objectContaining({ failure: expect.objectContaining({ code: 'conflict' }) }),
      undefined
    )
    expect(result.current.pending(target)).toBeUndefined()
  })

  it('merges saved details into the cached machine', async () => {
    mocks.details.mockResolvedValue(
      actionOk({
        ...target,
        ownerUserId: 'user-1',
        tags: ['ci'],
        note: 'n',
        displayName: 'Build',
        icon: 'linux',
        color: 'teal'
      })
    )
    const { result } = renderHook(() => useVirtualMachineActionRunner(), { wrapper })
    await act(async () => {
      await result.current.updateDetails(target, { displayName: 'Build' })
    })
    expect(machines()?.[0]).toMatchObject({
      displayName: 'Build',
      icon: 'linux',
      color: 'teal',
      tags: ['ci'],
      note: 'n'
    })
    expect(machines()?.[1]).toMatchObject({ displayName: null })
  })

  it('updates the cached autostart flag', async () => {
    mocks.autostart.mockResolvedValue(actionOk({ host, machine: { ...summary('shutoff'), autostart: true } }))
    const { result } = renderHook(() => useVirtualMachineActionRunner(), { wrapper })
    await act(async () => {
      await result.current.setAutostart(target, true)
    })
    expect(mocks.autostart).toHaveBeenCalledWith(target.hostId, target.uuid, true)
    expect(machines()?.[0]?.autostart).toBe(true)
  })
})

describe('Force off while another action is pending', () => {
  const startHanging = (result: { current: ReturnType<typeof useVirtualMachineActionRunner> }) => {
    let finish: (value: unknown) => void = () => undefined
    mocks.start.mockReturnValue(new Promise(resolve => (finish = resolve)))
    let pending: Promise<unknown> = Promise.resolve()
    act(() => {
      pending = result.current.run(target, 'start')
    })
    return async () => {
      finish(actionOk({ host, machine: summary('running') }))
      await pending
    }
  }

  it('runs at once, and the overtaken action does not put its older state back', async () => {
    const { result } = renderHook(() => useVirtualMachineActionRunner(), { wrapper })
    const finishStart = startHanging(result)
    expect(result.current.blocks(target, 'force-off')).toBe(false)
    expect(result.current.blocks(target, 'reboot')).toBe(true)

    mocks.forceOff.mockResolvedValue(actionOk({ host, machine: summary('crashed') }))
    await act(async () => {
      await result.current.run(target, 'force-off')
    })
    expect(mocks.forceOff).toHaveBeenCalledWith(target.hostId, target.uuid)
    expect(machines()?.[0]?.state).toBe('crashed')
    expect(result.current.pending(target)).toBe('start')

    const invalidate = vi.spyOn(client, 'invalidateQueries')
    await act(finishStart)
    expect(machines()?.[0]?.state).toBe('crashed')
    expect(invalidate).toHaveBeenCalledWith({ queryKey: virtualMachineListQueryKey })
    expect(result.current.pending(target)).toBeUndefined()
  })

  it('keeps the result of the other action when Force off fails', async () => {
    const { result } = renderHook(() => useVirtualMachineActionRunner(), { wrapper })
    const finishStart = startHanging(result)
    mocks.forceOff.mockResolvedValue(actionError({ message: 'No.', code: 'conflict' }))
    await act(async () => {
      await result.current.run(target, 'force-off')
    })
    await act(finishStart)
    expect(machines()?.[0]?.state).toBe('running')
  })

  it('runs one Force off at a time and lets nothing else start beside it', async () => {
    const { result } = renderHook(() => useVirtualMachineActionRunner(), { wrapper })
    mocks.forceOff.mockReturnValue(new Promise(() => undefined))
    act(() => void result.current.run(target, 'force-off'))
    expect(result.current.pending(target)).toBe('force-off')
    expect(result.current.blocks(target, 'force-off')).toBe(true)
    await act(async () => {
      expect(await result.current.run(target, 'force-off')).toMatchObject({ ok: false, error: { code: 'conflict' } })
      expect(await result.current.run(target, 'start')).toMatchObject({ ok: false, error: { code: 'conflict' } })
    })
    expect(mocks.forceOff).toHaveBeenCalledTimes(1)
    expect(mocks.start).not.toHaveBeenCalled()
  })
})

describe('several machines at once', () => {
  const second = { ...target, uuid: other }
  const refused = actionError({ message: 'Open machine limit reached.', code: 'conflict' })
  const accepted = (uuid = target.uuid) => actionOk({ host, machine: summary('running', uuid) })
  /** A bulk request that answers when the test says so. */
  const hold = (action: typeof mocks.startMany) => {
    const request = Promise.withResolvers<unknown>()
    action.mockReturnValueOnce(request.promise)
    return request
  }

  it('sends one request, resolves to the machines it worked for and shows one toast', async () => {
    mocks.startMany.mockResolvedValue(actionOk([accepted(), refused]))
    const { result } = renderHook(() => useVirtualMachineActionRunner(), { wrapper })
    let done: unknown
    await act(async () => {
      done = await result.current.runMany([target, second], 'start')
    })
    expect(mocks.startMany.mock.calls).toEqual([[[target, second]]])
    expect(done).toEqual([target])
    expect(machines()?.[0]?.state).toBe('running')
    expect(mocks.toast).not.toHaveBeenCalled()
    expect(mocks.summary).toHaveBeenCalledTimes(1)
    expect(mocks.summary).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Some machines could not be started',
        description: expect.stringContaining('Open machine limit reached.'),
        variant: 'danger'
      })
    )
  })

  it('frees each machine when its own result arrives', async () => {
    const rest = Promise.withResolvers<unknown>()
    mocks.shutdownMany.mockResolvedValueOnce(actionOk([accepted()])).mockReturnValueOnce(rest.promise)
    const { result } = renderHook(() => useVirtualMachineActionRunner(), { wrapper })
    let pending: Promise<unknown> = Promise.resolve()
    act(() => {
      pending = result.current.runMany([target, second], 'shutdown')
    })
    expect(result.current.pending(target)).toBe('shutdown')
    expect(result.current.pending(second)).toBe('shutdown')
    await act(async () => vi.advanceTimersByTimeAsync(0))
    expect(result.current.pending(target)).toBeUndefined()
    expect(result.current.shutdownInFlight(target)).toBe(true)
    expect(result.current.pending(second)).toBe('shutdown')
    await act(async () => {
      rest.resolve(actionOk([accepted(other)]))
      await pending
    })
    expect(mocks.shutdownMany.mock.calls).toEqual([[[target, second]], [[second]]])
    expect(result.current.pending(second)).toBeUndefined()
    expect(mocks.summary).toHaveBeenCalledWith({ title: 'Shutdown requested for 2 machines', variant: 'success' })
  })

  it('leaves a busy machine out of the request and counts it as failed', async () => {
    mocks.reboot.mockReturnValue(new Promise(() => undefined))
    mocks.startMany.mockResolvedValue(actionOk([accepted(other)]))
    const { result } = renderHook(() => useVirtualMachineActionRunner(), { wrapper })
    act(() => void result.current.run(target, 'reboot'))
    let done: unknown
    await act(async () => {
      done = await result.current.runMany([target, second], 'start')
    })
    expect(mocks.startMany.mock.calls).toEqual([[[second]]])
    expect(done).toEqual([second])
    expect(result.current.pending(target)).toBe('reboot')
    expect(mocks.summary).toHaveBeenCalledTimes(1)
    expect(mocks.summary).toHaveBeenCalledWith(expect.objectContaining({ variant: 'danger' }))
  })

  it('does not put back the state of a machine a Force off overtook', async () => {
    const request = hold(mocks.startMany)
    const { result } = renderHook(() => useVirtualMachineActionRunner(), { wrapper })
    let pending: Promise<unknown> = Promise.resolve()
    act(() => {
      pending = result.current.runMany([target, second], 'start')
    })
    mocks.forceOff.mockResolvedValue(actionOk({ host, machine: summary('crashed') }))
    await act(async () => {
      await result.current.run(target, 'force-off')
    })
    await act(async () => {
      request.resolve(actionOk([accepted(), accepted(other)]))
      await pending
    })
    expect(machines()?.[0]?.state).toBe('crashed')
  })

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

  it('counts every machine as failed when the request is lost', async () => {
    mocks.startMany.mockRejectedValue(new Error('Failed to fetch'))
    const { result } = renderHook(() => useVirtualMachineActionRunner(), { wrapper })
    let done: unknown
    await act(async () => {
      done = await result.current.runMany([target, second], 'start')
    })
    expect(done).toEqual([])
    expect(mocks.summary).toHaveBeenCalledTimes(1)
    expect(result.current.pending(target)).toBeUndefined()
    expect(result.current.pending(second)).toBeUndefined()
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
  it('stays in flight while the machine still runs', async () => {
    const { result } = renderHook(() => useVirtualMachineActionRunner(), { wrapper })
    await runShutdown(result)
    expect(result.current.shutdownInFlight(target)).toBe(true)
    expect(result.current.shutdownInFlight({ ...target, uuid: other })).toBe(false)
    act(() => vi.advanceTimersByTime(shutdownInFlightTimeoutMs - 1))
    expect(result.current.shutdownInFlight(target)).toBe(true)
  })

  it('ends when the stream reports the machine stopped', async () => {
    const { result } = renderHook(() => useVirtualMachineActionRunner(), { wrapper })
    await runShutdown(result)
    act(() => {
      client.setQueryData<VirtualMachineList>(virtualMachineListQueryKey, list => ({
        hosts: list?.hosts ?? [],
        machines: (list?.machines ?? []).map(machine =>
          machine.uuid === target.uuid ? { ...machine, state: 'shutoff' } : machine
        )
      }))
    })
    expect(result.current.shutdownInFlight(target)).toBe(false)
  })

  it('ends after 120 seconds and shows the real state again', async () => {
    const { result } = renderHook(() => useVirtualMachineActionRunner(), { wrapper })
    await runShutdown(result)
    act(() => vi.advanceTimersByTime(shutdownInFlightTimeoutMs))
    expect(result.current.shutdownInFlight(target)).toBe(false)
    expect(result.current.shutdownExpired(target)).toBe(true)
    expect(machines()?.[0]?.state).toBe('running')
  })

  it('does not call a shutdown expired when the machine stopped or a new action ran', async () => {
    const { result } = renderHook(() => useVirtualMachineActionRunner(), { wrapper })
    await runShutdown(result)
    expect(result.current.shutdownExpired(target)).toBe(false)
    act(() => vi.advanceTimersByTime(shutdownInFlightTimeoutMs))
    mocks.forceOff.mockResolvedValue(actionOk({ host, machine: summary('shutoff') }))
    await act(async () => {
      await result.current.run(target, 'force-off')
    })
    expect(result.current.shutdownExpired(target)).toBe(false)
  })

  it('does not start when the machine already stopped', async () => {
    mocks.shutdown.mockResolvedValue(actionOk({ host, machine: summary('shutoff') }))
    const { result } = renderHook(() => useVirtualMachineActionRunner(), { wrapper })
    await act(async () => {
      await result.current.run(target, 'shutdown')
    })
    expect(result.current.shutdownInFlight(target)).toBe(false)
  })

  it('ends when another action replaces the shutdown', async () => {
    const { result } = renderHook(() => useVirtualMachineActionRunner(), { wrapper })
    await runShutdown(result)
    mocks.forceOff.mockResolvedValue(actionOk({ host, machine: summary('shutoff') }))
    await act(async () => {
      await result.current.run(target, 'force-off')
    })
    expect(result.current.shutdownInFlight(target)).toBe(false)
  })

  it('does not end a shutdown when a failed request returns', async () => {
    const { result } = renderHook(() => useVirtualMachineActionRunner(), { wrapper })
    await runShutdown(result)
    mocks.pause.mockResolvedValue(actionError({ message: 'No.', code: 'conflict' }, 'request-2'))
    await act(async () => {
      await result.current.run(target, 'pause')
    })
    expect(result.current.shutdownInFlight(target)).toBe(true)
  })
})
