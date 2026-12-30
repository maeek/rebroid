'use client'

import { useState } from 'react'
import { useAddressText } from './use-address-filters'
import type { DataGridRowFocus } from './data-grid'
import type { LocalSearchItem } from '@/shared/ui/workspace-search/search-context'

type SearchText = {
  value: string
  applied: string
  onChange: (text: string) => void
  onSubmit: (text: string) => void
}

const useGridSearch = <T>(
  candidates: T[],
  describe: (row: T) => LocalSearchItem,
  { search: text, clearText }: { search: SearchText; clearText: () => void }
) => {
  const [focusRow, setFocusRow] = useState<DataGridRowFocus>()
  const matches = (item: LocalSearchItem, term: string) =>
    (item.keywords ?? `${item.title} ${item.detail}`).toLocaleLowerCase().includes(term)
  const applied = text.applied.trim().toLocaleLowerCase()
  const rows = applied ? candidates.filter(row => matches(describe(row), applied)) : candidates
  const items = (query: string) => {
    const term = query.trim().toLocaleLowerCase()
    const found: LocalSearchItem[] = []
    for (const row of candidates) {
      const item = describe(row)
      if (term && !matches(item, term)) continue
      if (item.href || item.open) {
        found.push(item)
        continue
      }
      found.push({
        ...item,
        open: () => {
          if (applied && !matches(item, applied)) clearText()
          setFocusRow({ id: item.key, onComplete: () => setFocusRow(undefined) })
        }
      })
    }
    return found
  }
  return { rows, focusRow, search: { ...text, items }, clearSearch: clearText }
}

/**
 * The text search of a grid whose rows are all in the browser. `search` goes to the workspace, which adds what the grid
 * lists. It finds rows of the whole collection, also those that the current text hides.
 *
 * `live` filters while typing. Without it the text applies once it is submitted.
 */
export function useLocalGridSearch<T>(
  candidates: T[],
  describe: (row: T) => LocalSearchItem,
  { live = false }: { live?: boolean } = {}
) {
  const [value, setValue] = useState('')
  const [applied, setApplied] = useState('')
  const apply = (next: string) => {
    setValue(next)
    setApplied(next)
  }
  return useGridSearch(candidates, describe, {
    search: { value, applied, onChange: live ? apply : setValue, onSubmit: live ? apply : setApplied },
    clearText: () => apply('')
  })
}

/** The same search for the main list of a page, which keeps the text in the address, as `useAddressFilters` does. */
export function useAddressGridSearch<T>(
  candidates: T[],
  describe: (row: T) => LocalSearchItem,
  options?: { local?: boolean }
) {
  return useGridSearch(candidates, describe, useAddressText(options))
}
