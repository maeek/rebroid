import type { KeyboardEvent } from 'react'

type RowKeyEvent = KeyboardEvent<HTMLTableRowElement>

/** What the keys of a row do. A key whose action is absent keeps what it does in the browser. */
export interface RowKeyActions {
  /** Up and down: to the next row, or to the card above or below. */
  move: (row: HTMLTableRowElement, step: 1 | -1) => void
  /** Left and right. Returns whether it used the key, which otherwise scrolls the table. */
  moveSideways: (row: HTMLTableRowElement, step: 1 | -1) => boolean
  toggleSelected?: () => void
  /** What Escape leaves, if anything: the details, then the selection, then the search. */
  escape?: () => void
  /** Opens the row. */
  open: (row: HTMLTableRowElement) => void
  /** Whether Space opens the row as well. */
  opensWithSpace: boolean
}

const verticalSteps: Partial<Record<string, 1 | -1>> = { ArrowDown: 1, j: 1, ArrowUp: -1, k: -1 }
const sidewaysSteps: Partial<Record<string, 1 | -1>> = { ArrowRight: 1, ArrowLeft: -1 }

/** The keys that move from row to row. */
export const isRowMoveKey = (key: string) => key in verticalSteps || key in sidewaysSteps

const ownsItsKeys = 'input, textarea, select, [contenteditable="true"], [role="menu"], [role="dialog"]'

export const handleRowKeyDown = (event: RowKeyEvent, actions: RowKeyActions) => {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
  const { key, currentTarget: row } = event
  const target = event.target as HTMLElement
  if (target.closest(ownsItsKeys)) return

  const vertical = verticalSteps[key]
  if (vertical) {
    event.preventDefault()
    actions.move(row, vertical)
    return
  }
  const sideways = sidewaysSteps[key]
  if (sideways) {
    if (actions.moveSideways(row, sideways)) event.preventDefault()
    return
  }
  if (key === 'x' && actions.toggleSelected) {
    event.preventDefault()
    actions.toggleSelected()
  } else if (key === 'Escape' && actions.escape) {
    event.preventDefault()
    event.stopPropagation()
    actions.escape()
  } else if (key === '/') {
    event.preventDefault()
    window.dispatchEvent(new CustomEvent('rebroid-open-workspace-search'))
  } else if (target === row && (key === 'Enter' || (key === ' ' && actions.opensWithSpace))) {
    event.preventDefault()
    actions.open(row)
  }
}
