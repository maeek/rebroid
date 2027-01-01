/* eslint-disable jsx-a11y/no-noninteractive-tabindex -- A focusable ARIA separator is a resize widget. */
'use client'

import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { useTranslations } from 'next-intl'
import { storeChoice, useStoredText } from '@/hooks/use-stored-choice'
import { cn } from '@/lib/utils'

const storageKey = 'rebroid.grid-details-width'
const widthVariable = '--grid-details-chosen-width'
/** The narrowest panel in pixels. globals.css has the same limits, for a window that is smaller than when it was set. */
const minWidth = 288
const maxWidth = () => Math.max(minWidth, Math.round(window.innerWidth / 2))
const withinLimits = (width: number) => Math.round(Math.min(maxWidth(), Math.max(minWidth, width)))

/** The edge that set the width last. A panel that is replaced goes after the next one is there. */
let widthOwner: object | null = null

const applyWidth = (width: number | null) => {
  const { style } = document.documentElement
  if (width === null) style.removeProperty(widthVariable)
  else style.setProperty(widthVariable, `${width}px`)
}

const ownWidth = (width: number | null) => {
  const owner = {}
  widthOwner = owner
  applyWidth(width)
  return () => {
    if (widthOwner === owner) applyWidth(null)
  }
}

/**
 * The left edge of the details panel, which a person drags to make it wider or narrower. This browser remembers the
 * width for every list. A drag moves only a CSS variable, so the list and the panel do not render for each step.
 */
export const DataGridDetailsResize = ({ panelRef }: { panelRef: RefObject<HTMLElement | null> }) => {
  const t = useTranslations('sharedUi.dataGrid')
  const stored = Number(useStoredText(storageKey)) || null
  const [measured, setMeasured] = useState<{ width: number; max: number } | null>(null)
  const dragRef = useRef<{ startX: number; startWidth: number; width: number | null } | null>(null)
  const [dragging, setDragging] = useState(false)

  const measure = () => {
    const width = panelRef.current?.getBoundingClientRect().width
    if (width) setMeasured({ width: Math.round(width), max: maxWidth() })
  }
  useLayoutEffect(() => ownWidth(stored), [stored])

  /** Keeps the width, or goes back to the one that the panel has by itself. */
  const keep = (width: number | null) => {
    applyWidth(width)
    storeChoice(storageKey, width === null ? '' : String(width))
    measure()
  }
  const endDrag = () => {
    const width = dragRef.current?.width
    dragRef.current = null
    setDragging(false)
    if (width) keep(width)
  }

  return (
    <div
      role='separator'
      tabIndex={0}
      aria-label={t('details.resize')}
      aria-orientation='vertical'
      aria-valuemin={minWidth}
      aria-valuemax={measured?.max}
      aria-valuenow={measured?.width ?? stored ?? minWidth}
      aria-valuetext={measured ? t('pixels', { count: measured.width }) : undefined}
      data-dragging={dragging || undefined}
      className={cn(
        'absolute inset-y-0 -left-2 z-10 w-3 cursor-col-resize touch-none select-none outline-none',
        'after:absolute after:top-1/2 after:left-1 after:h-10 after:w-1 after:-translate-y-1/2 after:rounded-full after:bg-surface-border after:transition-colors',
        'hover:after:bg-primary focus-visible:after:bg-primary data-dragging:after:bg-primary'
      )}
      onFocus={measure}
      onPointerDown={event => {
        if (event.button !== 0 || !panelRef.current) return
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
        const startWidth = panelRef.current.getBoundingClientRect().width
        dragRef.current = { startX: event.clientX, startWidth, width: null }
        setDragging(true)
      }}
      onPointerMove={event => {
        const drag = dragRef.current
        if (!drag) return
        drag.width = withinLimits(drag.startWidth + drag.startX - event.clientX)
        applyWidth(drag.width)
      }}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onDoubleClick={() => keep(null)}
      onKeyDown={event => {
        const current = panelRef.current?.getBoundingClientRect().width ?? minWidth
        const step = event.shiftKey ? 64 : 16
        const widths: Record<string, number | null> = {
          ArrowLeft: withinLimits(current + step),
          ArrowRight: withinLimits(current - step),
          Home: minWidth,
          End: maxWidth(),
          Enter: null
        }
        const width = widths[event.key]
        if (width === undefined) return
        event.preventDefault()
        keep(width)
      }}
    />
  )
}
