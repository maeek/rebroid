'use client'

import { createContext, useContext, useEffect, useState } from 'react'

type ClearSelection = () => void

/** Holds the clear action of the grid that currently owns the selection. */
export interface ClearSelectionHandle {
  clear: () => void
  /** Registers a clear action and returns its unregister function. */
  register: (clear: ClearSelection) => () => void
}

const createClearSelectionHandle = (): ClearSelectionHandle => {
  let current: ClearSelection | null = null
  return {
    clear: () => current?.(),
    register: clear => {
      current = clear
      return () => {
        if (current === clear) current = null
      }
    }
  }
}

/** Lets the workspace's floating selection bar clear the selection that the grid inside it owns. */
export const DataGridClearSelectionContext = createContext<ClearSelectionHandle | null>(null)

export const useClearSelectionHandle = (): ClearSelectionHandle => useState(createClearSelectionHandle)[0]

/** Registers how the grid clears its selection, kept current on every render. */
export const useRegisterClearSelection = (clear: ClearSelection | undefined) => {
  const handle = useContext(DataGridClearSelectionContext)
  useEffect(() => {
    if (!handle || !clear) return
    return handle.register(clear)
  })
}
