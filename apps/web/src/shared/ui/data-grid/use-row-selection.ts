'use client'

import { useCallback, useMemo, useState } from 'react'
import type { Dispatch, SetStateAction } from 'react'
import { useValueChange } from '@/hooks/use-value-change'
import { retainVisibleSelectedIds } from '@/shared/model/visible-selection'

const rowIdsSignature = (rows: readonly { id: string }[]) => rows.map(row => row.id).join('\u0000')

/**
 * Row selection limited to `rows`: an id is dropped once its row leaves the list, so a row hidden by a filter does not
 * come back selected when the filter clears. Pruning happens during render when the listed ids change, so no effect
 * has to do it.
 */
export const useRowSelection = <TRow extends { id: string }>(rows: readonly TRow[]) => {
  const [storedIds, setStoredIds] = useState<Set<string>>(() => new Set())
  useValueChange([rowIdsSignature(rows)], () => setStoredIds(current => retainVisibleSelectedIds(rows, current)))
  const selectedIds = useMemo(() => retainVisibleSelectedIds(rows, storedIds), [rows, storedIds])
  const setSelectedIds: Dispatch<SetStateAction<Set<string>>> = useCallback(
    action =>
      setStoredIds(current =>
        typeof action === 'function' ? action(retainVisibleSelectedIds(rows, current)) : action
      ),
    [rows]
  )
  const deselect = useCallback(
    (ids: ReadonlySet<string>) =>
      setStoredIds(current =>
        [...current].some(id => ids.has(id)) ? new Set([...current].filter(id => !ids.has(id))) : current
      ),
    []
  )
  const clearSelection = useCallback(() => setStoredIds(new Set()), [])

  return { selectedIds, setSelectedIds, deselect, clearSelection }
}
