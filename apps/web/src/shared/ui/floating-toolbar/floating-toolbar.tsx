'use client'

import { useState, type ReactNode } from 'react'
import { IconChevronDown, IconChevronUp, IconGripVertical } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { Surface } from '@/components/ui/surface'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { useFloatingToolbarDrag } from './use-floating-toolbar-drag'

/**
 * The controls over a screen that has the whole display. Collapsed, it is one short row that can be dragged out of the
 * way; the rest opens under it. It fills the nearest positioned element and lets everything beside it through.
 */
export const FloatingToolbar = ({
  labels,
  start,
  fades = false,
  actions,
  children
}: {
  labels: { toolbar: string; title: string; move: string; show: string; hide: string }
  /** Where along the top edge it starts. */
  start?: 'left' | 'center'
  /** Nearly disappears while it is collapsed and nobody points at it. */
  fades?: boolean
  /** What stays in reach while it is collapsed, such as the way out of fullscreen. */
  actions?: ReactNode
  /** What it opens. */
  children: ReactNode
}) => {
  const [expanded, setExpanded] = useState(false)
  const { boundsRef, toolbarRef, position, dragHandle } = useFloatingToolbarDrag(start)
  const ToggleIcon = expanded ? IconChevronUp : IconChevronDown
  const toggleLabel = expanded ? labels.hide : labels.show

  return (
    <div
      ref={boundsRef}
      className='pointer-events-none absolute top-[calc(0.5rem+env(safe-area-inset-top))] right-[calc(0.5rem+env(safe-area-inset-right))] bottom-[calc(0.5rem+env(safe-area-inset-bottom))] left-[calc(0.5rem+env(safe-area-inset-left))] z-30'
    >
      <Surface
        ref={toolbarRef}
        level='floating'
        role='group'
        aria-label={labels.toolbar}
        className={cn(
          'pointer-events-auto absolute flex max-h-full flex-col rounded-panel bg-surface-floating-control shadow-floating-control',
          fades && 'motion-safe:transition-opacity motion-safe:duration-200',
          fades && !expanded && 'opacity-40 focus-within:opacity-100 hover:opacity-100 touch:opacity-70'
        )}
        style={{ left: position.x, top: position.y }}
      >
        <div className='flex shrink-0 items-center gap-1 p-1'>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                {...dragHandle}
                type='button'
                size='icon-md'
                variant='ghost'
                aria-label={labels.move}
                aria-keyshortcuts='ArrowLeft ArrowRight ArrowUp ArrowDown'
                className='size-(--viewer-chrome-height) touch-none cursor-grab select-none active:cursor-grabbing'
                onContextMenu={event => event.preventDefault()}
              >
                <IconGripVertical aria-hidden />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{labels.move}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type='button'
                size='md'
                variant='ghost'
                aria-label={toggleLabel}
                aria-expanded={expanded}
                className='h-(--viewer-chrome-height) gap-1 px-2'
                onClick={() => setExpanded(current => !current)}
              >
                {labels.title}
                <ToggleIcon aria-hidden />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{toggleLabel}</TooltipContent>
          </Tooltip>
          {actions}
        </div>
        {expanded ? children : null}
      </Surface>
    </div>
  )
}
