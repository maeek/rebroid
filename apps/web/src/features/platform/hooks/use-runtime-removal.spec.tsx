import { act, renderHook } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { useRuntimeRemoval } from './use-runtime-removal'

vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))

it.each(['image', 'network'] as const)('preserves selection for each failed %s removal', async resource => {
  const outcomes = ['success', 'failure', 'rejected'] as const
  for (const first of outcomes) {
    for (const second of [undefined, ...outcomes]) {
      const batch = second ? [first, second] : [first]
      const items = batch.map((_, i) => ({ id: String(i) }))
      const selected = new Set(items.map(item => item.id))
      const refresh = vi.fn()
      const remove = vi.fn((id: string) => {
        const outcome = batch[Number(id)]
        if (outcome === 'rejected') return Promise.reject(new Error('Offline'))
        return Promise.resolve(outcome === 'success' ? actionOk(id) : actionError({ message: 'In use' }))
      })
      const { result, unmount } = renderHook(() =>
        useRuntimeRemoval({
          resource,
          remove,
          refresh,
          deselectItems: ids => ids.forEach(id => selected.delete(id))
        })
      )
      act(() => result.current.setPendingRemove(items))
      await act(() => result.current.confirmRemoval())
      expect([...selected]).toEqual(items.filter((_, i) => batch[i] !== 'success').map(item => item.id))
      const singleFailure = batch.length === 1 && first !== 'success'
      expect(refresh).toHaveBeenCalledTimes(singleFailure ? 0 : 1)
      expect(result.current.pendingRemove).toEqual(singleFailure ? items : null)
      expect(result.current.busyId).toBeNull()
      expect(remove.mock.calls.flat()).toEqual(items.map(item => item.id))
      expect(toast).toHaveBeenCalled()
      unmount()
      vi.clearAllMocks()
    }
  }
})

it('titles the bulk removal toast after the resource', async () => {
  const items = [{ id: 'a' }, { id: 'b' }]
  const { result } = renderHook(() =>
    useRuntimeRemoval({
      resource: 'network',
      remove: id => Promise.resolve(id === 'a' ? actionOk(id) : actionError({ message: 'In use' })),
      refresh: vi.fn(),
      deselectItems: vi.fn()
    })
  )
  act(() => result.current.setPendingRemove(items))
  await act(() => result.current.confirmRemoval())
  expect(toast).toHaveBeenCalledWith(
    expect.objectContaining({ title: 'Some networks could not be removed', variant: 'danger' })
  )
})
