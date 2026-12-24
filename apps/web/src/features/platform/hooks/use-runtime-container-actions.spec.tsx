import { act, renderHook } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import {
  startPlatformContainersAction,
  stopPlatformContainersAction
} from '@/server/orchestrator/platform/container-actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { useRuntimeContainerActions } from './use-runtime-container-actions'
import type { PlatformContainer } from '@/shared/contracts/platform'

vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))
vi.mock('@/server/orchestrator/platform/container-actions', () => ({
  removePlatformContainerAction: vi.fn(),
  removePlatformContainersAction: vi.fn(),
  startPlatformContainerAction: vi.fn(),
  startPlatformContainersAction: vi.fn(),
  stopPlatformContainerAction: vi.fn(),
  stopPlatformContainersAction: vi.fn()
}))

beforeEach(() => {
  vi.resetAllMocks()
})

it('leaves failed containers selected and retries only those containers', async () => {
  const containers = ['stopped', 'conflict', 'offline'].map(id => ({ id, state: 'running' }) as PlatformContainer)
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
    .mockImplementation(async ids => actionOk(ids.map(id => actionOk({ id: String(id), stopped: true }))))

  const selected = new Set(containers.map(container => container.id))
  const deselectItems = (ids: ReadonlySet<string>) => ids.forEach(id => selected.delete(id))
  const refresh = vi.fn()
  const { result, rerender } = renderHook(
    ({ selectedContainers }) => useRuntimeContainerActions({ selectedContainers, deselectItems, refresh }),
    { initialProps: { selectedContainers: containers } }
  )
  await act(() => result.current.runBulkContainerAction('stop'))
  expect([...selected]).toEqual(['conflict', 'offline'])
  expect(refresh).toHaveBeenCalledOnce()
  expect(toast).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      description: '1 succeeded, 2 failed. It changed or is in use. Refresh and try again. Container is busy',
      variant: 'danger'
    })
  )

  rerender({ selectedContainers: containers.filter(container => selected.has(container.id)) })
  await act(() => result.current.runBulkContainerAction('stop'))
  expect(stop.mock.calls).toEqual([[['stopped', 'conflict', 'offline']], [['offline']], [['conflict', 'offline']]])
  expect(selected.size).toBe(0)
  // A successful stop refreshes the page itself.
  expect(refresh).toHaveBeenCalledOnce()
})

it('starts only stopped platform containers and reports only those', async () => {
  const containers = [
    { id: 'platform', state: 'exited', applicationId: null },
    { id: 'device', state: 'exited', applicationId: 'app' },
    { id: 'running', state: 'running', applicationId: null }
  ] as PlatformContainer[]
  const start = vi.mocked(startPlatformContainersAction)
  start.mockResolvedValue(actionOk([actionOk({ id: 'platform', started: true })]))
  const deselectItems = vi.fn()

  const { result } = renderHook(() =>
    useRuntimeContainerActions({ selectedContainers: containers, deselectItems, refresh: vi.fn() })
  )
  expect(result.current.bulkTargets.start.map(container => container.id)).toEqual(['platform'])
  expect(result.current.bulkTargets.stop.map(container => container.id)).toEqual(['running'])
  await act(() => result.current.runBulkContainerAction('start'))
  expect(start).toHaveBeenCalledExactlyOnceWith(['platform'])
  // Skipped containers were not started, so they stay selected and are not counted as successes.
  expect(deselectItems).toHaveBeenCalledExactlyOnceWith(new Set(['platform']))
  expect(toast).toHaveBeenLastCalledWith({ title: 'Selected containers started', variant: 'success' })
})

it('does nothing when no selected container can start', async () => {
  const containers = [{ id: 'running', state: 'running', applicationId: null }] as PlatformContainer[]
  const refresh = vi.fn()
  const { result } = renderHook(() =>
    useRuntimeContainerActions({ selectedContainers: containers, deselectItems: vi.fn(), refresh })
  )
  expect(result.current.bulkTargets.start).toEqual([])
  await act(() => result.current.runBulkContainerAction('start'))
  expect(startPlatformContainersAction).not.toHaveBeenCalled()
  expect(refresh).not.toHaveBeenCalled()
})
