import { act, renderHook } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { useRuntimeRemoval } from './use-runtime-removal'
import type { DockerResourceRef } from '@/shared/contracts/platform'

vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))

const removed = (id: string) => actionOk({ id, removed: true })
const inUse = actionError({ message: 'In use', code: 'conflict' })

const removeSelected = async (
  resource: 'image' | 'network' | 'volume',
  ids: string[],
  remove: Parameters<typeof useRuntimeRemoval>[0]['remove']
) => {
  const items = ids.map(id => ({ hostId: 'local', id }))
  const deselectItems = vi.fn()
  const refresh = vi.fn()
  const { result } = renderHook(() => useRuntimeRemoval({ resource, remove, refresh, deselectItems }))
  act(() => result.current.setPendingRemove(items))
  await act(() => result.current.confirmRemoval())
  expect(result.current.busyId).toBeNull()
  expect(toast).toHaveBeenCalledOnce()
  return { deselected: [...deselectItems.mock.lastCall![0]], refresh, pendingRemove: result.current.pendingRemove }
}

beforeEach(() => {
  vi.resetAllMocks()
})

it('removes several items in one request and leaves the refresh to the server', async () => {
  const remove = vi.fn(async (items: DockerResourceRef[]) => actionOk(items.map(({ id }) => removed(id))))
  const { deselected, refresh, pendingRemove } = await removeSelected('image', ['a', 'b'], remove)
  expect(remove).toHaveBeenCalledExactlyOnceWith([
    { hostId: 'local', id: 'a' },
    { hostId: 'local', id: 'b' }
  ])
  expect(toast).toHaveBeenCalledWith({ title: 'Selected images removed', variant: 'success' })
  expect(deselected).toEqual(['local/a', 'local/b'])
  expect(refresh).not.toHaveBeenCalled()
  expect(pendingRemove).toBeNull()
})

it('keeps the items that were not removed selected, and names the resource', async () => {
  const { deselected, refresh, pendingRemove } = await removeSelected('network', ['a', 'b'], async () =>
    actionOk([removed('a'), inUse])
  )
  expect(toast).toHaveBeenCalledWith(
    expect.objectContaining({ title: 'Some networks could not be removed', variant: 'danger' })
  )
  expect(deselected).toEqual(['local/a'])
  // The removal that worked refreshes the page itself.
  expect(refresh).not.toHaveBeenCalled()
  expect(pendingRemove).toBeNull()
})

it('removes each of two equal ids on its own host and keeps the one that was refused selected', async () => {
  const items = ['local', '0d3f6a52-7c1e-4b88-9a55-2f6f4c1d7e90'].map(hostId => ({ hostId, id: 'data' }))
  const remove = vi.fn(async () => actionOk([inUse, removed('data')]))
  const deselectItems = vi.fn()
  const { result } = renderHook(() =>
    useRuntimeRemoval({ resource: 'volume', remove, refresh: vi.fn(), deselectItems })
  )
  act(() => result.current.setPendingRemove(items))
  await act(() => result.current.confirmRemoval())

  expect(remove).toHaveBeenCalledExactlyOnceWith(items)
  expect([...deselectItems.mock.lastCall![0]]).toEqual(['0d3f6a52-7c1e-4b88-9a55-2f6f4c1d7e90/data'])
})

it('titles the removal of one item after that item', async () => {
  const { deselected, refresh, pendingRemove } = await removeSelected('volume', ['a'], async () =>
    actionOk([removed('a')])
  )
  expect(toast).toHaveBeenCalledWith({ title: 'Volume removed', variant: 'success' })
  expect(deselected).toEqual(['local/a'])
  expect(refresh).not.toHaveBeenCalled()
  expect(pendingRemove).toBeNull()
})

it.each([
  ['a refusal', async () => actionOk([inUse])],
  ['a refused request', async () => inUse],
  ['a lost request', () => Promise.reject(new Error('Offline'))]
])('leaves the confirmation of one item open after %s', async (_, remove) => {
  const { deselected, refresh, pendingRemove } = await removeSelected('image', ['a'], remove)
  expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Could not remove image', variant: 'danger' }))
  expect(deselected).toEqual([])
  expect(refresh).toHaveBeenCalledOnce()
  expect(pendingRemove).toEqual([{ hostId: 'local', id: 'a' }])
})
