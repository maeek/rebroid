import { act, renderHook } from '@testing-library/react'
import { expect, it } from 'vitest'
import { useLocalGridSearch } from './use-local-grid-search'

const candidates = [
  { key: 'first', title: 'Checkout', detail: 'QA', keywords: 'Checkout QA morning' },
  { key: 'second', title: 'Scanner', detail: 'QA', keywords: 'Scanner QA nightly' }
]
const describeRow = (row: (typeof candidates)[number]) => ({ ...row })

it('reveals a metadata match hidden by the current text filter without applying a mutation', () => {
  const { result } = renderHook(() => useLocalGridSearch(candidates, describeRow))
  act(() => result.current.search.onSubmit('morning'))
  expect(result.current.rows.map(row => row.key)).toEqual(['first'])
  const matches = result.current.search.items('NIGHTLY')
  expect(matches.map(item => item.title)).toEqual(['Scanner'])
  expect(result.current.search.applied).toBe('morning')
  act(() => matches[0].open?.())
  expect(result.current.search).toMatchObject({ value: '', applied: '' })
  expect(result.current.focusRow?.id).toBe('second')
})

it('filters once the text is submitted, or while typing when live', () => {
  const { result } = renderHook(() => useLocalGridSearch(candidates, describeRow))
  act(() => result.current.search.onChange('scanner'))
  expect(result.current.rows).toHaveLength(2)
  act(() => result.current.search.onSubmit('scanner'))
  expect(result.current.rows.map(row => row.key)).toEqual(['second'])
  act(() => result.current.clearSearch())
  expect(result.current.search).toMatchObject({ value: '', applied: '' })
  expect(result.current.rows).toHaveLength(2)

  const live = renderHook(() => useLocalGridSearch(candidates, describeRow, { live: true }))
  act(() => live.result.current.search.onChange('scanner'))
  expect(live.result.current.rows.map(row => row.key)).toEqual(['second'])
})
