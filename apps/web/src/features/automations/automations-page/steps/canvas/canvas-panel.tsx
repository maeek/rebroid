'use client'

import type { ReactNode, Ref } from 'react'
import { IconX, type Icon } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/** Panels over the full-bleed canvas look exactly like the app sidebar: its surface and radius, no border or shadow. */
export const canvasFloatingPanelClassName = 'xl:rounded-panel xl:bg-surface-navigation'

/** Height left under the floating toolbar, with the shell's 0.5rem inset below. */
export const canvasPanelMaxHeightClassName = 'max-h-[calc(100dvh-var(--workflow-toolbar-height)-1rem)]'

/** Where the floating side panels start: under the toolbar, with the shell's inset. */
export const canvasPanelTopClassName = 'top-[calc(var(--workflow-toolbar-height)+0.5rem)]'

/**
 * The shell both side panels share: a header of the same height with a title, its actions and one button to fold or
 * close the panel, then a body that scrolls on its own.
 */
export function CanvasPanel({
  ref,
  label,
  title,
  icon,
  actions,
  dismissLabel,
  DismissIcon = IconX,
  onDismiss,
  children,
  className,
  bodyClassName
}: {
  ref?: Ref<HTMLElement>
  label: string
  title: ReactNode
  icon?: ReactNode
  actions?: ReactNode
  dismissLabel?: string
  DismissIcon?: Icon
  onDismiss?: () => void
  children: ReactNode
  className?: string
  bodyClassName?: string
}) {
  return (
    <section
      ref={ref}
      aria-label={label}
      className={cn(
        'grid min-w-0 grid-rows-[auto_minmax(0,1fr)] overflow-hidden rounded-panel bg-surface-navigation',
        canvasPanelMaxHeightClassName,
        className
      )}
    >
      <header className='flex h-12 min-w-0 items-center gap-2 border-b border-surface-border/50 pr-2 pl-3'>
        {icon}
        <h2 className='min-w-0 flex-1 truncate text-sm font-medium'>{title}</h2>
        {actions}
        {onDismiss && dismissLabel ? (
          <Button
            type='button'
            variant='ghost'
            size='icon-sm'
            aria-label={dismissLabel}
            title={dismissLabel}
            onClick={onDismiss}
          >
            <DismissIcon
              aria-hidden
              className='size-4'
            />
          </Button>
        ) : null}
      </header>
      <div className={cn('scrollbar-thin min-h-0 overflow-x-hidden overflow-y-auto', bodyClassName)}>{children}</div>
    </section>
  )
}
