'use client'

import { createContext, useContext, useEffect, useRef, type RefObject } from 'react'

type ClearSelectionHandle = RefObject<(() => void) | null>

/** Lets the workspace's floating selection bar clear the selection that the grid inside it owns. */
export const DataGridClearSelectionContext = createContext<ClearSelectionHandle | null>(null)

export const useClearSelectionHandle = (): ClearSelectionHandle => useRef<(() => void) | null>(null)

/** Registers how the grid clears its selection, kept current on every render. */
export const useRegisterClearSelection = (clear: (() => void) | undefined) => {
  const handle = useContext(DataGridClearSelectionContext)
  useEffect(() => {
    if (!handle) return
    handle.current = clear ?? null
    return () => {
      if (handle.current === clear) handle.current = null
    }
  })
}
