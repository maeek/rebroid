import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import {
  pausePlatformContainerAction,
  removePlatformContainerAction,
  removePlatformContainersAction,
  restartPlatformContainersAction,
  startPlatformContainerAction,
  startPlatformContainersAction,
  stopPlatformContainersAction
} from '@/server/orchestrator/platform/container-actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { dockerRowId } from '@/shared/model/platform/docker-host'
import { useRuntimeContainerActions } from './use-runtime-container-actions'
import type { OnDockerHost, PlatformContainer } from '@/shared/contracts/platform'

vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))
vi.mock('@/server/orchestrator/platform/container-actions', () => ({
  killPlatformContainerAction: vi.fn(),
  pausePlatformContainerAction: vi.fn(),
  renamePlatformContainerAction: vi.fn(),
  unpausePlatformContainerAction: vi.fn(),
  restartPlatformContainerAction: vi.fn(),
  restartPlatformContainersAction: vi.fn(),
  removePlatformContainerAction: vi.fn(),
  removePlatformContainersAction: vi.fn(),
  startPlatformContainerAction: vi.fn(),
  startPlatformContainersAction: vi.fn(),
  stopPlatformContainerAction: vi.fn(),
  stopPlatformContainersAction: vi.fn()
}))

type ContainerRow = OnDockerHost<PlatformContainer>

const local = (id: string) => ({ hostId: 'local', id })

beforeEach(() => {
  vi.resetAllMocks()
})

it('leaves failed containers selected and retries only those containers', async () => {
  const containers = ['stopped', 'conflict', 'offline'].map(
    id => ({ hostId: 'local', id, state: 'running' }) as ContainerRow
  )
  const stop = vi.mocked(stopPlatformContainersAction)
  // The first request ends early, and the one for the last container is lost.
  stop
    .mockResolvedValueOnce(
      actionOk([
        actionOk({ id: 'stopped', stopped: true }),
        actionError({ message: 'Container is busy', code: 'conflict' })
      ])
    )
    .mockRejectedValueOnce(new Error('Could not reach the server'))
    .mockImplementation(async targets => actionOk(targets.map(target => actionOk({ id: target.id, stopped: true }))))

  const selected = new Set(containers.map(dockerRowId))
  const deselectItems = (ids: ReadonlySet<string>) => ids.forEach(id => selected.delete(id))
  const refresh = vi.fn()
  const { result, rerender } = renderHook(
    ({ selectedContainers }) =>
      useRuntimeContainerActions({ selectedContainers, deselectItems, refresh, startUpdates: vi.fn() }),
    { initialProps: { selectedContainers: containers } }
  )
  await act(() => result.current.runBulkContainerAction('stop'))
  expect([...selected]).toEqual(['local/conflict', 'local/offline'])
  expect(refresh).toHaveBeenCalledOnce()
  expect(toast).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      description: '1 succeeded, 2 failed. It changed or is in use. Refresh and try again. Container is busy',
      variant: 'danger'
    })
  )

  rerender({ selectedContainers: containers.filter(container => selected.has(dockerRowId(container))) })
  await act(() => result.current.runBulkContainerAction('stop'))
  expect(stop.mock.calls).toEqual([
    [['stopped', 'conflict', 'offline'].map(local)],
    [[local('offline')]],
    [['conflict', 'offline'].map(local)]
  ])
  expect(selected.size).toBe(0)
  // A successful stop refreshes the page itself.
  expect(refresh).toHaveBeenCalledOnce()
})

it('starts only stopped platform containers and reports only those', async () => {
  const containers = [
    { hostId: 'local', id: 'platform', state: 'exited', applicationId: null },
    { hostId: 'local', id: 'device', state: 'exited', applicationId: 'app' },
    { hostId: 'local', id: 'running', state: 'running', applicationId: null }
  ] as ContainerRow[]
  const start = vi.mocked(startPlatformContainersAction)
  start.mockResolvedValue(actionOk([actionOk({ id: 'platform', started: true })]))
  const deselectItems = vi.fn()

  const { result } = renderHook(() =>
    useRuntimeContainerActions({
      selectedContainers: containers,
      deselectItems,
      refresh: vi.fn(),
      startUpdates: vi.fn()
    })
  )
  expect(result.current.bulkTargets.start.map(container => container.id)).toEqual(['platform'])
  expect(result.current.bulkTargets.stop.map(container => container.id)).toEqual(['running'])
  await act(() => result.current.runBulkContainerAction('start'))
  expect(start).toHaveBeenCalledExactlyOnceWith([local('platform')])
  // Skipped containers were not started, so they stay selected and are not counted as successes.
  expect(deselectItems).toHaveBeenCalledExactlyOnceWith(new Set(['local/platform']))
  expect(toast).toHaveBeenLastCalledWith({ title: 'Selected containers started', variant: 'success' })
})

it('does nothing when no selected container can start', async () => {
  const containers = [{ hostId: 'local', id: 'running', state: 'running', applicationId: null }] as ContainerRow[]
  const refresh = vi.fn()
  const { result } = renderHook(() =>
    useRuntimeContainerActions({
      selectedContainers: containers,
      deselectItems: vi.fn(),
      refresh,
      startUpdates: vi.fn()
    })
  )
  expect(result.current.bulkTargets.start).toEqual([])
  await act(() => result.current.runBulkContainerAction('start'))
  expect(startPlatformContainersAction).not.toHaveBeenCalled()
  expect(refresh).not.toHaveBeenCalled()
})

it('restarts only the running containers that Docker alone looks after', async () => {
  const containers = [
    { hostId: 'local', id: 'web', state: 'running', applicationId: null, managed: false },
    { hostId: 'local', id: 'stopped', state: 'exited', applicationId: null, managed: false },
    { hostId: 'local', id: 'device', state: 'running', applicationId: 'app', managed: true, labels: {} }
  ] as ContainerRow[]
  vi.mocked(restartPlatformContainersAction).mockResolvedValue(actionOk([actionOk({ id: 'web', changed: true })]))
  const { result } = renderHook(() =>
    useRuntimeContainerActions({
      selectedContainers: containers,
      deselectItems: vi.fn(),
      refresh: vi.fn(),
      startUpdates: vi.fn()
    })
  )
  await act(() => result.current.runBulkContainerAction('restart'))
  expect(restartPlatformContainersAction).toHaveBeenCalledExactlyOnceWith([local('web')])
})

it('pauses at once, and says so when Docker refuses', async () => {
  const row = { hostId: 'local', id: 'web', state: 'running', applicationId: null } as ContainerRow
  vi.mocked(pausePlatformContainerAction).mockResolvedValueOnce(actionError({ message: 'Busy', code: 'conflict' }))
  const refresh = vi.fn()
  const { result } = renderHook(() =>
    useRuntimeContainerActions<ContainerRow>({
      selectedContainers: [],
      deselectItems: vi.fn(),
      refresh,
      startUpdates: vi.fn()
    })
  )
  await act(() => result.current.runInstantAction('pause', row))
  expect(toast).toHaveBeenLastCalledWith(
    expect.objectContaining({ title: 'Could not pause container', variant: 'danger' })
  )
  vi.mocked(pausePlatformContainerAction).mockResolvedValueOnce(actionOk({ id: 'web', changed: true }))
  await act(() => result.current.runInstantAction('pause', row))
  expect(pausePlatformContainerAction).toHaveBeenLastCalledWith(local('web'))
  expect(toast).toHaveBeenLastCalledWith({ title: 'Container paused', variant: 'success' })
})

describe('containers of another host', () => {
  // A copied container directory gives two hosts a container with the same id.
  const rows = ['local', 'host-2'].map(
    hostId => ({ hostId, id: 'same', state: 'exited', applicationId: null }) as ContainerRow
  )
  const remote = rows[1]!

  it('starts the container on the host of its row', async () => {
    vi.mocked(startPlatformContainerAction).mockResolvedValue(actionOk({ id: 'same', started: true }))
    const { result } = renderHook(() =>
      useRuntimeContainerActions({
        selectedContainers: [],
        deselectItems: vi.fn(),
        refresh: vi.fn(),
        startUpdates: vi.fn()
      })
    )
    await act(() => result.current.runInstantAction('start', remote))
    expect(startPlatformContainerAction).toHaveBeenCalledExactlyOnceWith({ hostId: 'host-2', id: 'same' })
  })

  it('removes the container on the host of its row', async () => {
    vi.mocked(removePlatformContainerAction).mockResolvedValue(actionOk({ id: 'same', removed: true }))
    const { result } = renderHook(() =>
      useRuntimeContainerActions<ContainerRow>({
        selectedContainers: [],
        deselectItems: vi.fn(),
        refresh: vi.fn(),
        startUpdates: vi.fn()
      })
    )
    act(() => result.current.askContainerAction('remove', remote))
    await act(() => result.current.runContainerAction())
    expect(removePlatformContainerAction).toHaveBeenCalledExactlyOnceWith({
      hostId: 'host-2',
      id: 'same',
      force: false
    })
  })

  it('removes only the selected one of two containers with the same id', async () => {
    vi.mocked(removePlatformContainersAction).mockResolvedValue(actionOk([actionOk({ id: 'same', removed: true })]))
    const deselectItems = vi.fn()
    const { result } = renderHook(() =>
      useRuntimeContainerActions({
        selectedContainers: [remote],
        deselectItems,
        refresh: vi.fn(),
        startUpdates: vi.fn()
      })
    )
    await act(() => result.current.runBulkContainerAction('remove'))
    expect(removePlatformContainersAction).toHaveBeenCalledExactlyOnceWith([{ hostId: 'host-2', id: 'same' }])
    expect(deselectItems).toHaveBeenCalledExactlyOnceWith(new Set(['host-2/same']))
  })
})

it('updates only what the last check found something newer for', async () => {
  const row = (id: string, changes: Partial<ContainerRow>) =>
    ({ hostId: 'local', id, names: [id], state: 'running', update: 'available', ...changes }) as ContainerRow
  const containers = [row('old', {}), row('new', { update: 'current' }), row('own', { ownService: true })]
  const startUpdates = vi.fn(async () => undefined)
  const deselectItems = vi.fn()
  const { result } = renderHook(() =>
    useRuntimeContainerActions({ selectedContainers: containers, deselectItems, refresh: vi.fn(), startUpdates })
  )
  await act(() => result.current.runBulkContainerAction('update'))
  expect(startUpdates).toHaveBeenCalledWith([{ hostId: 'local', id: 'old', name: 'old' }])
  expect(deselectItems).toHaveBeenCalledWith(new Set([dockerRowId(containers[0])]))
})
