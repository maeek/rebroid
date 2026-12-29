import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import { getBff } from '@/lib/http/bff'
import { startPlatformContainerUpdatesAction } from '@/server/orchestrator/platform/container-actions'
import { ActionResultError, actionError, actionOk } from '@/shared/actions/action-result'
import { dockerRowId } from '@/shared/model/platform/docker-host'
import { useContainerUpdates } from './use-container-updates'
import type { PlatformContainerUpdate } from '@/shared/contracts/platform'

vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn(), toastFailure: vi.fn() }))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/server/orchestrator/platform/container-actions', () => ({ startPlatformContainerUpdatesAction: vi.fn() }))

const web = { hostId: 'local', id: 'web', name: 'web' }
const db = { hostId: 'local', id: 'db', name: 'db' }

const answer = (phase: PlatformContainerUpdate['phase'], message: string | null = null) =>
  ({ id: 'job', containerId: 'next', name: 'web', image: 'web:1', phase, message }) satisfies PlatformContainerUpdate

const titles = () => vi.mocked(toast).mock.calls.map(([{ title }]) => title)

beforeEach(() => {
  vi.resetAllMocks()
  vi.useFakeTimers()
  vi.mocked(startPlatformContainerUpdatesAction).mockImplementation(async targets =>
    actionOk(targets.map(({ id }) => actionOk({ id: `job of ${id}` })))
  )
})

afterEach(() => vi.useRealTimers())

const poll = () => act(() => vi.advanceTimersByTimeAsync(1_500))

const open = async (...targets: (typeof web)[]) => {
  const onEnded = vi.fn()
  const hook = renderHook(() => useContainerUpdates(onEnded))
  await act(() => hook.result.current.start(targets))
  return { onEnded, ...hook }
}

it('follows an update until it ends', async () => {
  const { onEnded, result } = await open(web)
  const phase = () => result.current.phases.get(dockerRowId(web))
  expect(phase()).toBe('queued')
  vi.mocked(getBff).mockResolvedValueOnce(answer('pulling')).mockResolvedValueOnce(answer('updated'))
  await poll()
  expect(phase()).toBe('pulling')
  expect(onEnded).not.toHaveBeenCalled()
  await poll()
  expect(phase()).toBeUndefined()
  expect(onEnded).toHaveBeenCalledWith(web, answer('updated'))
  expect(titles()).toEqual(['“web” updated'])
  await poll()
  expect(getBff).toHaveBeenCalledTimes(2)
})

it('tells of several that went well once, when all have ended', async () => {
  const { onEnded } = await open(web, db)
  vi.mocked(getBff)
    .mockResolvedValueOnce(answer('updated'))
    .mockResolvedValueOnce(answer('checking'))
    .mockResolvedValueOnce(answer('updated'))
  await poll()
  expect(onEnded).toHaveBeenCalledTimes(1)
  expect(toast).not.toHaveBeenCalled()
  await poll()
  expect(titles()).toEqual(['2 containers updated'])
})

it('says why the old container is back', async () => {
  await open(web)
  vi.mocked(getBff).mockResolvedValue(answer('restored', 'The new container failed its own health check.'))
  await poll()
  expect(toast).toHaveBeenCalledWith({
    title: '“web” was not updated, the old container is back',
    description: 'The new container failed its own health check.',
    variant: 'danger'
  })
})

it('asks again after a silence, and gives up when the job is unknown', async () => {
  const { onEnded } = await open(web)
  vi.mocked(getBff)
    .mockRejectedValueOnce(new Error('offline'))
    .mockRejectedValueOnce(new ActionResultError({ message: 'Not found', code: 'not_found', requestId: '' }))
  await poll()
  expect(onEnded).not.toHaveBeenCalled()
  await poll()
  expect(onEnded).toHaveBeenCalledWith(web, null)
  expect(titles()).toEqual(['The update of “web” could not be followed'])
})

it('reports one that could not be started and follows the other', async () => {
  vi.mocked(startPlatformContainerUpdatesAction).mockResolvedValue(
    actionOk([actionError({ message: 'This container is paused.', code: 'conflict' }), actionOk({ id: 'job' })])
  )
  const { result } = await open(web, db)
  expect(titles()).toEqual(['Could not update “web”'])
  expect([...result.current.phases.keys()]).toEqual([dockerRowId(db)])
})
