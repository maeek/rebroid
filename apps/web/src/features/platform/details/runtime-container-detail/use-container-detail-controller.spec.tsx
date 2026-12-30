import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { WithQueries } from '@/test/with-queries'
import { addContainerJobs } from '../../hooks/container-jobs'
import { useContainerDetailController } from './use-container-detail-controller'
import type { PlatformContainer, PlatformContainerUpdate } from '@/shared/contracts/platform'

const { router } = vi.hoisted(() => ({ router: { refresh: vi.fn(), replace: vi.fn(), push: vi.fn() } }))
vi.mock('next/navigation', async importOriginal => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  usePathname: () => '/admin/docker/containers/local/web',
  useRouter: () => router
}))
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('./perform-container-action', () => ({
  performContainerAction: vi.fn(),
  performInstantContainerAction: vi.fn()
}))
vi.mock('@/server/orchestrator/platform/container-actions', () => ({
  removePlatformContainersAction: vi.fn(),
  renamePlatformContainerAction: vi.fn(),
  restartPlatformContainersAction: vi.fn(),
  startPlatformContainersAction: vi.fn(),
  startPlatformContainerUpdatesAction: vi.fn(),
  stopPlatformContainersAction: vi.fn()
}))

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers()
  vi.mocked(getBff).mockResolvedValue({
    id: 'job',
    containerId: 'next',
    name: 'web',
    image: 'web:1',
    phase: 'updated',
    message: null
  } satisfies PlatformContainerUpdate)
})
afterEach(() => vi.useRealTimers())

const finishJobOf = async (id: string) => {
  const container = { id: 'web', shortId: 'web', names: ['web'], state: 'running' } as unknown as PlatformContainer
  const { result } = renderHook(() => useContainerDetailController('local', container), { wrapper: WithQueries })
  act(() => addContainerJobs([{ kind: 'edit', target: { hostId: 'local', id, name: id }, jobId: `edit of ${id}` }]))
  const { job } = result.current
  await act(() => vi.advanceTimersByTimeAsync(1_500))
  return job
}

it('goes to the container that takes the place of this one', async () => {
  expect(await finishJobOf('web')).toMatchObject({ kind: 'edit' })
  expect(router.replace).toHaveBeenCalledWith('/admin/docker/containers/local/next')
})

it('stays on its page when another container has been replaced', async () => {
  expect(await finishJobOf('db')).toBeUndefined()
  expect(router.replace).not.toHaveBeenCalled()
  expect(router.refresh).toHaveBeenCalled()
})

it('leaves for the list once the container is removed, and stays after any other action', async () => {
  const container = { id: 'web', shortId: 'web', names: ['web'], state: 'exited' } as unknown as PlatformContainer
  const { result } = renderHook(() => useContainerDetailController('local', container), { wrapper: WithQueries })
  const confirm = async (action: 'stop' | 'remove') => {
    act(() => result.current.handlers.onAction(action))
    await act(() => result.current.actions.runContainerAction())
  }
  await confirm('stop')
  expect(router.refresh).toHaveBeenCalledOnce()
  expect(router.push).not.toHaveBeenCalled()
  await confirm('remove')
  expect(router.push).toHaveBeenCalledExactlyOnceWith('/admin/docker/containers')
  expect(router.refresh).toHaveBeenCalledOnce()
})
