'use client'

import { useCallback, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import { cn } from '@/lib/utils'

const storageKey = 'rebroid.workflow-editor.outline-width'
const defaultWidth = 38
const minWidth = 26
const maxWidth = 62
const keyboardStep = 2

const clamp = (value: number) => Math.min(maxWidth, Math.max(minWidth, value))

const readStoredWidth = () => {
  try {
    const stored = Number(window.localStorage.getItem(storageKey))
    return Number.isFinite(stored) && stored > 0 ? clamp(stored) : defaultWidth
  } catch {
    return defaultWidth
  }
}

const widthListeners = new Set<() => void>()
const subscribeToStoredWidth = (listener: () => void) => {
  widthListeners.add(listener)
  return () => widthListeners.delete(listener)
}
const serverWidth = () => defaultWidth

/** Percentage of the editor given to the step sequence; the side panel takes the rest. */
export function useWorkflowPaneWidth() {
  // Storage is browser-only: the server and hydration render use the default, then the saved width applies.
  const storedWidth = useSyncExternalStore(subscribeToStoredWidth, readStoredWidth, serverWidth)
  const [draggedWidth, setDraggedWidth] = useState<number>()
  const update = useCallback((next: number, persist = true) => {
    const value = clamp(Math.round(next * 10) / 10)
    if (!persist) {
      setDraggedWidth(value)
      return
    }
    setDraggedWidth(undefined)
    try {
      window.localStorage.setItem(storageKey, String(value))
    } catch {
      // Private browsing can refuse storage; the width still applies for this visit.
      setDraggedWidth(value)
    }
    for (const listener of widthListeners) listener()
  }, [])
  return { width: draggedWidth ?? storedWidth, update }
}

export function WorkflowPaneResizer({
  container,
  width,
  controls,
  onWidth
}: {
  container: RefObject<HTMLElement | null>
  width: number
  controls: string
  onWidth: (width: number, persist?: boolean) => void
}) {
  const dragging = useRef(false)
  const [active, setActive] = useState(false)
  const widthAt = (clientX: number) => {
    const rect = container.current?.getBoundingClientRect()
    return rect && rect.width > 0 ? ((clientX - rect.left) / rect.width) * 100 : width
  }

  return (
    // A focusable separator is the ARIA window-splitter pattern: it takes pointer and arrow-key input.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <div
      role='separator'
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
      aria-orientation='vertical'
      aria-label='Resize step sequence and step settings'
      aria-controls={controls}
      aria-valuemin={minWidth}
      aria-valuemax={maxWidth}
      aria-valuenow={Math.round(width)}
      aria-valuetext={`Step sequence ${Math.round(width)}% wide`}
      title='Drag to resize. Double-click to reset.'
      data-workflow-pane-resizer=''
      className='group/resizer relative hidden cursor-col-resize touch-none self-stretch outline-none select-none xl:block'
      onPointerDown={event => {
        if (event.button !== 0) return
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
        dragging.current = true
        setActive(true)
      }}
      onPointerMove={event => {
        if (dragging.current) onWidth(widthAt(event.clientX), false)
      }}
      onPointerUp={event => {
        if (!dragging.current) return
        dragging.current = false
        setActive(false)
        onWidth(widthAt(event.clientX))
      }}
      onPointerCancel={() => {
        dragging.current = false
        setActive(false)
        onWidth(width)
      }}
      onDoubleClick={() => onWidth(defaultWidth)}
      onKeyDown={event => {
        let next: number | null = null
        if (event.key === 'ArrowLeft') next = width - keyboardStep
        else if (event.key === 'ArrowRight') next = width + keyboardStep
        else if (event.key === 'Home') next = minWidth
        else if (event.key === 'End') next = maxWidth
        else if (event.key === 'Enter') next = defaultWidth
        if (next === null) return
        event.preventDefault()
        onWidth(next)
      }}
    >
      <div className='sticky top-[calc(var(--workflow-toolbar-bottom)+var(--workflow-workspace-gap))] flex h-[min(100%,var(--workflow-editor-height))] justify-center'>
        <span
          aria-hidden
          className={cn(
            'my-2 w-px rounded-full bg-transparent transition-[background-color,width] duration-150 ease-out',
            'group-hover/resizer:w-0.5 group-hover/resizer:bg-primary/60 group-focus-visible/resizer:w-0.5 group-focus-visible/resizer:bg-primary',
            active && 'w-0.5 bg-primary'
          )}
        />
      </div>
    </div>
  )
}
