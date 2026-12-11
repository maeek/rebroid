'use client'

import { useCallback, useMemo, useState } from 'react'
import type { Dispatch, SetStateAction } from 'react'
import { retainVisibleSelectedIds } from '@/shared/model/visible-selection'

/**
 * Row selection limited to `rows`: an id stops counting as selected once its row leaves the list, and the next
 * selection change drops it. The selection is derived during render, so no effect has to prune it.
 */
export const useRowSelection = <TRow extends { id: string }>(rows: readonly TRow[]) => {
  const [storedIds, setStoredIds] = useState<Set<string>>(() => new Set())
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
