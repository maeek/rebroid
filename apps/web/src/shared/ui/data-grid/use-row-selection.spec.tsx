import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { hostResourceKey } from '@/shared/model/virtual-machines/host-resource-key'
import { useRowSelection } from './use-row-selection'

const rows = (...ids: string[]) => ids.map(id => ({ id }))

describe('useRowSelection', () => {
  it('counts only rows that are still listed', () => {
    const { result, rerender } = renderHook(({ items }) => useRowSelection(items), {
      initialProps: { items: rows('a', 'b', 'c') }
    })
    act(() => result.current.setSelectedIds(new Set(['a', 'c'])))
    rerender({ items: rows('a', 'b') })

    expect([...result.current.selectedIds]).toEqual(['a'])
  })

  it('drops hidden ids on the next change instead of restoring them', () => {
    const { result, rerender } = renderHook(({ items }) => useRowSelection(items), {
      initialProps: { items: rows('a', 'b') }
    })
    act(() => result.current.setSelectedIds(new Set(['a', 'b'])))
    rerender({ items: rows('a') })
    act(() => result.current.setSelectedIds(current => new Set([...current, 'x'])))
    rerender({ items: rows('a', 'b', 'x') })

    expect([...result.current.selectedIds]).toEqual(['a', 'x'])
  })

  it('does not restore ids hidden by a filter when the filter clears', () => {
    const { result, rerender } = renderHook(({ items }) => useRowSelection(items), {
      initialProps: { items: rows('a', 'b', 'c') }
    })
    act(() => result.current.setSelectedIds(new Set(['a', 'c'])))
    rerender({ items: rows('a') })
    expect([...result.current.selectedIds]).toEqual(['a'])

    rerender({ items: rows('a', 'b', 'c') })
    expect([...result.current.selectedIds]).toEqual(['a'])
  })

  it('keeps the selection when the same rows arrive as a new array', () => {
    const { result, rerender } = renderHook(({ items }) => useRowSelection(items), {
      initialProps: { items: rows('a', 'b') }
    })
    act(() => result.current.setSelectedIds(new Set(['a', 'b'])))
    const selected = result.current.selectedIds
    rerender({ items: rows('a', 'b') })
    expect(result.current.selectedIds).toBe(selected)
  })

  it('deselects and clears', () => {
    const { result } = renderHook(() => useRowSelection(rows('a', 'b', 'c')))
    act(() => result.current.setSelectedIds(new Set(['a', 'b', 'c'])))
    act(() => result.current.deselect(new Set(['b'])))
    expect([...result.current.selectedIds]).toEqual(['a', 'c'])

    act(() => result.current.clearSelection())
    expect(result.current.selectedIds.size).toBe(0)
  })

  it('answers the selected rows that are listed, in their order', () => {
    const { result, rerender } = renderHook(({ items }) => useRowSelection(items), {
      initialProps: { items: rows('a', 'b', 'c') }
    })
    act(() => result.current.setSelectedIds(new Set(['c', 'a'])))
    expect(result.current.selected).toEqual(rows('a', 'c'))
    rerender({ items: rows('c') })
    expect(result.current.selected).toEqual(rows('c'))
  })

  it('names rows without an id as the grid does', () => {
    const items = [
      { hostId: 'one', uuid: 'x' },
      { hostId: 'two', uuid: 'x' }
    ]
    const { result } = renderHook(() => useRowSelection(items, hostResourceKey))
    act(() => result.current.setSelectedIds(new Set(['two/x'])))
    expect(result.current.selected).toEqual([items[1]])
  })
})
