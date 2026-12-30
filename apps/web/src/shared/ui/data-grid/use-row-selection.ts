'use client'

import { useCallback, useMemo, useState } from 'react'
import type { Dispatch, SetStateAction } from 'react'
import { useValueChange } from '@/hooks/use-value-change'
import { retainVisibleSelectedIds } from '@/shared/model/visible-selection'

export interface RowSelection<TRow> {
  selectedIds: Set<string>
  /** The selected rows, in the order of the list. Bulk actions work on these. */
  selected: TRow[]
  setSelectedIds: Dispatch<SetStateAction<Set<string>>>
  deselect: (ids: ReadonlySet<string>) => void
  clearSelection: () => void
}

const ownId = (row: unknown) => (row as { id: string }).id

/**
 * Row selection limited to `rows`: an id is dropped once its row leaves the list, so a row hidden by a filter does not
 * come back selected when the filter clears. Pass the rows on screen, so that a bulk action never reaches a hidden
 * one. Pruning happens during render when the listed ids change, so no effect has to do it.
 *
 * `rowId` names a row that has no `id` of its own. It is the one that the grid gets as `getRowId`; keep it stable.
 */
export function useRowSelection<TRow extends { id: string }>(rows: readonly TRow[]): RowSelection<TRow>
export function useRowSelection<TRow>(rows: readonly TRow[], rowId: (row: TRow) => string): RowSelection<TRow>
export function useRowSelection<TRow>(rows: readonly TRow[], rowId: (row: TRow) => string = ownId): RowSelection<TRow> {
  const [storedIds, setStoredIds] = useState<Set<string>>(() => new Set())
  const listedIds = useMemo(() => rows.map(rowId), [rows, rowId])
  useValueChange([listedIds.join('\u0000')], () =>
    setStoredIds(current => retainVisibleSelectedIds(listedIds, current))
  )
  const selectedIds = useMemo(() => retainVisibleSelectedIds(listedIds, storedIds), [listedIds, storedIds])
  const selected = useMemo(() => rows.filter(row => selectedIds.has(rowId(row))), [rows, rowId, selectedIds])
  const setSelectedIds: Dispatch<SetStateAction<Set<string>>> = useCallback(
    action =>
      setStoredIds(current =>
        typeof action === 'function' ? action(retainVisibleSelectedIds(listedIds, current)) : action
      ),
    [listedIds]
  )
  const deselect = useCallback(
    (ids: ReadonlySet<string>) =>
      setStoredIds(current =>
        [...current].some(id => ids.has(id)) ? new Set([...current].filter(id => !ids.has(id))) : current
      ),
    []
  )
  const clearSelection = useCallback(() => setStoredIds(new Set()), [])

  return { selectedIds, selected, setSelectedIds, deselect, clearSelection }
}
