import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  removePlatformContainerAction,
  restartPlatformContainersAction,
  startPlatformContainerAction
} from '@/server/orchestrator/platform/container-actions'
import { actionOk } from '@/shared/actions/action-result'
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
})
