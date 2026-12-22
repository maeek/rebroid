import { act, renderHook } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { useRuntimeRemoval } from './use-runtime-removal'

vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))

const removed = (id: string) => actionOk({ id, removed: true })
const inUse = actionError({ message: 'In use', code: 'conflict' })

const removeSelected = async (
  resource: 'image' | 'network' | 'volume',
  ids: string[],
  remove: Parameters<typeof useRuntimeRemoval>[0]['remove']
) => {
  const items = ids.map(id => ({ id }))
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
  const remove = vi.fn(async (ids: string[]) => actionOk(ids.map(removed)))
  const { deselected, refresh, pendingRemove } = await removeSelected('image', ['a', 'b'], remove)
  expect(remove).toHaveBeenCalledExactlyOnceWith(['a', 'b'])
  expect(toast).toHaveBeenCalledWith({ title: 'Selected images removed', variant: 'success' })
  expect(deselected).toEqual(['a', 'b'])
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
  expect(deselected).toEqual(['a'])
  // The removal that worked refreshes the page itself.
  expect(refresh).not.toHaveBeenCalled()
  expect(pendingRemove).toBeNull()
})

it('titles the removal of one item after that item', async () => {
  const { deselected, refresh, pendingRemove } = await removeSelected('volume', ['a'], async () =>
    actionOk([removed('a')])
  )
  expect(toast).toHaveBeenCalledWith({ title: 'Volume removed', variant: 'success' })
  expect(deselected).toEqual(['a'])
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
  expect(pendingRemove).toEqual([{ id: 'a' }])
})
