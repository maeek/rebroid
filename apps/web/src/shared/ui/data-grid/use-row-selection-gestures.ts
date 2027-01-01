import { useRef, useState, type MouseEvent, type PointerEvent } from 'react'
import { coarsePointerQuery } from '@/hooks/use-coarse-pointer'
import { useMediaQuery } from '@/hooks/use-media-query'
import { useRegisterClearSelection } from './data-grid-clear-selection'
import { isNestedInteractiveTarget } from './data-grid-row-interactions'
import type { DataGridLoadingState, DataGridSelectionState } from './data-grid'

const longPressMs = 450
/** How far a finger may move, in pixels, before a long press becomes a scroll. */
const longPressTolerance = 10

/**
 * How rows are selected. On touch, a long press or Select starts selecting and further taps toggle rows, as in native
 * lists. The row menu opens from its ⋯ button as a bottom sheet there, so the long press is not shared with it.
 */
export const useRowSelectionGestures = (
  selection: DataGridSelectionState | undefined,
  loading: DataGridLoadingState | undefined
) => {
  // Null until the browser knows. The styles hide the checkboxes of a touch list from the first paint on.
  const pointer = useMediaQuery(coarsePointerQuery, null)
  const coarsePointer = pointer === true
  const [selectMode, setSelectMode] = useState(false)
  const longPress = useRef<{ timer?: number; x: number; y: number; fired: boolean }>({ x: 0, y: 0, fired: false })

  const touchSelection = coarsePointer && selection && !selection.disabled ? selection : undefined
  const selecting = Boolean(selection?.selectedIds.size) || Boolean(touchSelection && selectMode)

  const clear = () => {
    selection?.onSelectedIdsChange(new Set())
    setSelectMode(false)
  }
  useRegisterClearSelection(selection ? clear : undefined)

  const toggle = (id: string) => {
    if (!selection || selection.disabled || selection.canSelectId?.(id) === false) return
    const next = new Set(selection.selectedIds)
    if (next.has(id)) next.delete(id)
    else if (next.size < (selection.maxSelected ?? Infinity)) next.add(id)
    else return
    selection.onSelectedIdsChange(next)
  }

  const cancelLongPress = () => window.clearTimeout(longPress.current.timer)
  /** Whether a long press just selected the row, so the click that ends it does nothing more. */
  const takeLongPress = () => {
    const { fired } = longPress.current
    longPress.current.fired = false
    return fired
  }

  /** What a row listens to for selecting by touch; nothing without it. */
  const touchHandlers = (rowId: string) => {
    if (!touchSelection) return undefined
    return {
      onPointerDown: (event: PointerEvent<HTMLTableRowElement>) => {
        longPress.current.fired = false
        if (event.pointerType !== 'touch') return
        if (isNestedInteractiveTarget(event.target, event.currentTarget)) return
        cancelLongPress()
        longPress.current.x = event.clientX
        longPress.current.y = event.clientY
        longPress.current.timer = window.setTimeout(() => {
          longPress.current.fired = true
          navigator.vibrate?.(10)
          toggle(rowId)
        }, longPressMs)
      },
      onPointerMove: (event: PointerEvent<HTMLTableRowElement>) => {
        const { x, y } = longPress.current
        if (Math.hypot(event.clientX - x, event.clientY - y) > longPressTolerance) cancelLongPress()
      },
      onPointerUp: cancelLongPress,
      onPointerCancel: cancelLongPress,
      onClickCapture: selecting
        ? (event: MouseEvent<HTMLTableRowElement>) => {
            // While selecting, the whole row is the target, so a tap on its link does not leave the list.
            const { target } = event
            // A dialog of a cell is outside the row, but its events pass through it.
            if (!(target instanceof Element) || !event.currentTarget.contains(target)) return
            if (target.closest('[data-select-cell], [data-row-menu-cell]')) return
            event.preventDefault()
            event.stopPropagation()
            if (!takeLongPress()) toggle(rowId)
          }
        : undefined
    }
  }

  return {
    coarsePointer,
    /** The selection while rows can be selected by touch. */
    touchSelection,
    /** Whether Select has a place in the header, also while it waits for the rows or for a new read of them. */
    touchLayout: pointer !== false && Boolean(selection || loading?.selectable),
    selecting,
    /** Whether Escape has something to clear. */
    clearable: Boolean(selection?.selectedIds.size) || selectMode,
    startSelecting: () => setSelectMode(true),
    clear,
    toggle,
    takeLongPress,
    touchHandlers
  }
}

export type RowSelectionGestures = ReturnType<typeof useRowSelectionGestures>
