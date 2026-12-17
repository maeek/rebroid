'use client'

import { useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import { consoleHeightStep, minConsoleHeight } from './console-preferences'

/**
 * The drag handle on the player's bottom edge. It is a separator with pointer capture and keyboard control: arrows
 * move it by one step, Home and End jump to the smallest and tallest height.
 */
export const ConsoleSplitter = ({
  height,
  max,
  onChange,
  onFit
}: {
  height: number
  max: number
  onChange: (height: number) => void
  /** Double-click: fit the guest's aspect ratio to the page width. */
  onFit: () => void
}) => {
  const t = useTranslations('virtualMachines.console.splitter')
  const drag = useRef<{ pointerId: number; startY: number; startHeight: number } | null>(null)

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.currentTarget.setPointerCapture?.(event.pointerId)
    drag.current = { pointerId: event.pointerId, startY: event.clientY, startHeight: height }
  }
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const start = drag.current
    if (start?.pointerId !== event.pointerId) return
    onChange(start.startHeight + event.clientY - start.startY)
  }
  const onPointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current?.pointerId !== event.pointerId) return
    drag.current = null
    event.currentTarget.releasePointerCapture?.(event.pointerId)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const next = {
      ArrowDown: height + consoleHeightStep,
      ArrowRight: height + consoleHeightStep,
      ArrowUp: height - consoleHeightStep,
      ArrowLeft: height - consoleHeightStep,
      Home: minConsoleHeight,
      End: max
    }[event.key]
    if (next === undefined) return
    event.preventDefault()
    onChange(next)
  }

  return (
    // An ARIA window splitter is a focusable separator: the lint rules do not know it is interactive.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <div
      role='separator'
      aria-orientation='horizontal'
      aria-label={t('label')}
      aria-valuemin={minConsoleHeight}
      aria-valuemax={max}
      aria-valuenow={height}
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
      data-slot='console-splitter'
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onDoubleClick={onFit}
      onKeyDown={onKeyDown}
      className={cn(
        'group flex h-4 w-full shrink-0 cursor-row-resize touch-none items-center justify-center outline-none select-none',
        'focus-visible:bg-accent'
      )}
    >
      <span
        aria-hidden='true'
        className='h-1 w-12 rounded-full bg-foreground-muted/40 transition-colors group-hover:bg-foreground-muted group-focus-visible:bg-primary'
      />
    </div>
  )
}
