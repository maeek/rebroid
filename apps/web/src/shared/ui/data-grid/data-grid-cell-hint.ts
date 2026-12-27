'use client'

import { createContext, use } from 'react'
import { cellHintAttribute } from './data-grid-cell-text'

/** Whether a grid, with its one tooltip for all cells, is around. */
export const DataGridCellContext = createContext(false)

/** The full form of a short value: for the grid's tooltip within a grid, as a plain title anywhere else. */
export const useCellHint = () => {
  const inGrid = use(DataGridCellContext)
  return (text: string | null | undefined) => {
    if (!text) return
    return inGrid ? { [cellHintAttribute]: text } : { title: text }
  }
}
