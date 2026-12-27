'use client'

import { useState } from 'react'
import type { DataGridRowFocus } from './data-grid'
import type { LocalSearchItem } from '@/shared/ui/workspace-search/search-context'

/**
 * The text search of a grid whose rows are all in the browser. `search` goes to the workspace, which adds what the grid
 * lists. It finds rows of the whole collection, also those that the current text hides.
 *
 * `live` filters while typing. Without it the text applies once it is submitted.
 */
export function useLocalGridSearch<T>(
  candidates: T[],
  describe: (row: T) => LocalSearchItem,
  { initialText = '', live = false }: { initialText?: string; live?: boolean } = {}
) {
  const [draft, setDraft] = useState(initialText)
  const [text, setText] = useState(initialText)
  const [focusRow, setFocusRow] = useState<DataGridRowFocus>()
  const apply = (next: string) => {
    setDraft(next)
    setText(next)
  }
  const matches = (item: LocalSearchItem, term: string) =>
    (item.keywords ?? `${item.title} ${item.detail}`).toLocaleLowerCase().includes(term)
  const applied = text.trim().toLocaleLowerCase()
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
          if (applied && !matches(item, applied)) apply('')
          setFocusRow({ id: item.key, onComplete: () => setFocusRow(undefined) })
        }
      })
    }
    return found
  }
  return {
    rows,
    focusRow,
    search: { value: draft, applied: text, items, onChange: live ? apply : setDraft, onSubmit: live ? apply : setText },
    clearSearch: () => apply('')
  }
}
