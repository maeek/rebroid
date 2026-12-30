import { useLayoutEffect, useState, type RefObject } from 'react'
import { adjacentCard } from './adjacent-card'
import type { DataGridRowFocus } from './data-grid'
import type { GridEntry } from './data-grid-row-entries'
import type { RowData } from '@tanstack/react-table'

const focusInView = (element: HTMLElement | null | undefined) => {
  element?.focus({ preventScroll: true })
  element?.scrollIntoView?.({ block: 'nearest' })
}

/**
 * Moves focus between rows, skipping group headers, and to the row that `focusRow` asks for. A row outside a window
 * scrolls in first and takes focus once it is drawn.
 */
export const useGridRowFocus = <TData extends RowData>({
  entries,
  containerRef,
  focusRow,
  requested,
  loading,
  windowed,
  scrollToIndex,
  virtualItems
}: {
  entries: { list: GridEntry<TData>[]; indexById: Map<string, number> }
  containerRef: RefObject<HTMLDivElement | null>
  focusRow: DataGridRowFocus | undefined
  /** Where the row of `focusRow` is, and whether it is drawn. */
  requested: { index: number; ready: boolean }
  loading: boolean
  windowed: boolean
  scrollToIndex: (index: number) => void
  /** Changes with the rows that are drawn. */
  virtualItems: unknown
}) => {
  const [pendingFocusId, setPendingFocusId] = useState<string>()
  const { index: requestedIndex, ready: requestedReady } = requested

  useLayoutEffect(() => {
    if (!focusRow || loading || !requestedReady) return
    const row = containerRef.current?.querySelector<HTMLElement>(`[data-grid-row-index="${requestedIndex}"]`)
    const target = focusRow.selector ? row?.querySelector<HTMLElement>(focusRow.selector) : row
    target?.focus({ preventScroll: true })
    target?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
    focusRow.onComplete?.(Boolean(target))
  }, [focusRow, loading, requestedIndex, requestedReady, containerRef])

  useLayoutEffect(() => {
    if (!pendingFocusId) return
    const index = entries.indexById.get(pendingFocusId) ?? -1
    const element = containerRef.current?.querySelector<HTMLElement>(`[data-grid-row-index="${index}"]`)
    if (!element) return
    focusInView(element)
    setPendingFocusId(undefined)
  }, [pendingFocusId, entries, containerRef, virtualItems])

  return {
    focusEntry: (fromIndex: number, step: 1 | -1) => {
      let index = fromIndex + step
      while (entries.list[index]?.kind === 'group') index += step
      const entry = entries.list[index]
      if (entry?.kind !== 'row') return
      const element = containerRef.current?.querySelector<HTMLElement>(`[data-grid-row-index="${index}"]`)
      if (element) focusInView(element)
      else if (windowed) {
        setPendingFocusId(entry.row.id)
        scrollToIndex(index)
      }
    },
    focusCard: (from: HTMLElement, step: 1 | -1) => {
      const all = containerRef.current?.querySelectorAll<HTMLElement>('[data-grid-row-index]') ?? []
      focusInView(adjacentCard([...all], from, step))
    }
  }
}
