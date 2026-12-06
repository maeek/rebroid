'use client'

import { useState } from 'react'
import type { DataGridRowFocus } from './data-grid'
import type { LocalSearchItem } from '@/shared/ui/workspace-search/search-context'

/** Search the complete facet-filtered collection, even when the table already has a text filter. */
export function useLocalGridSearch<T>(
  candidates: T[],
  appliedText: string,
  describe: (row: T) => LocalSearchItem,
  clearText?: () => void
) {
  const [focusRow, setFocusRow] = useState<DataGridRowFocus>()
  const matches = (item: LocalSearchItem, term: string) =>
    (item.keywords ?? `${item.title} ${item.detail}`).toLocaleLowerCase().includes(term)
  const applied = appliedText.trim().toLocaleLowerCase()
  const rows = applied ? candidates.filter(row => matches(describe(row), applied)) : candidates
  const searchItems = (text: string) => {
    const term = text.trim().toLocaleLowerCase()
    const items: LocalSearchItem[] = []
    for (const row of candidates) {
      const item = describe(row)
      if (term && !matches(item, term)) continue
      if (item.href || item.open) {
        items.push(item)
        continue
      }
      items.push({
        ...item,
        open: () => {
          if (applied && !matches(item, applied)) clearText?.()
          setFocusRow({ id: item.key, onComplete: () => setFocusRow(undefined) })
        }
      })
    }
    return items
  }
  return { rows, searchItems, focusRow }
}
