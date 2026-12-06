import { act, renderHook } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { useLocalGridSearch } from './use-local-grid-search'

it('reveals a metadata match hidden by the current text filter without applying a mutation', () => {
  const clearText = vi.fn()
  const candidates = [
    { key: 'first', title: 'Checkout', detail: 'QA', keywords: 'Checkout QA morning' },
    { key: 'second', title: 'Scanner', detail: 'QA', keywords: 'Scanner QA nightly' }
  ]
  const { result } = renderHook(() => useLocalGridSearch(candidates, 'morning', row => ({ ...row }), clearText))
  expect(result.current.rows.map(row => row.key)).toEqual(['first'])
  const matches = result.current.searchItems('NIGHTLY')
  expect(matches.map(item => item.title)).toEqual(['Scanner'])
  expect(clearText).not.toHaveBeenCalled()
  act(() => matches[0].open?.())
  expect(clearText).toHaveBeenCalledOnce()
  expect(result.current.focusRow?.id).toBe('second')
})
