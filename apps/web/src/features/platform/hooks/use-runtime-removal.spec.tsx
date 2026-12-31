import { act, renderHook } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import { actionOk } from '@/shared/actions/action-result'
import { useRuntimeRemoval } from './use-runtime-removal'

vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))

const removed = (id: string) => actionOk({ id, removed: true })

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

it('titles the removal of one item after that item', async () => {
  const { deselected, refresh, pendingRemove } = await removeSelected('volume', ['a'], async () =>
    actionOk([removed('a')])
  )
  expect(toast).toHaveBeenCalledWith({ title: 'Volume removed', variant: 'success' })
  expect(deselected).toEqual(['local/a'])
  expect(refresh).not.toHaveBeenCalled()
  expect(pendingRemove).toBeNull()
})
