import { useState } from 'react'
import { renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { useValueChange } from './use-value-change'

const useResettingDraft = (source: string, scope: string) => {
  const [draft, setDraft] = useState(source)
  const [renders, setRenders] = useState(0)
  useValueChange([source, scope], () => {
    setDraft(source)
    setRenders(count => count + 1)
  })
  return { draft, renders, setDraft }
}

describe('useValueChange', () => {
  it('resets state in the same render when a watched value changes, and not on mount', () => {
    const { result, rerender } = renderHook(({ source, scope }) => useResettingDraft(source, scope), {
      initialProps: { source: 'a', scope: 'x' }
    })
    expect(result.current).toMatchObject({ draft: 'a', renders: 0 })
    rerender({ source: 'a', scope: 'x' })
    expect(result.current.renders).toBe(0)
    rerender({ source: 'b', scope: 'x' })
    expect(result.current).toMatchObject({ draft: 'b', renders: 1 })
    rerender({ source: 'b', scope: 'y' })
    expect(result.current).toMatchObject({ draft: 'b', renders: 2 })
  })
})
