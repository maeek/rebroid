import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

/**
 * Header and list controls that belong together, on one band: ghost buttons and a view switch. They keep the visual
 * size of a control on its own, and on touch screens their hit area grows to 44px.
 */
export const ControlGroup = ({ className, ...props }: ComponentProps<'div'>) => (
  <div
    data-slot='control-group'
    className={cn(
      "flex w-fit shrink-0 items-center gap-0.5 rounded-full bg-surface-band [&_button]:h-(--page-header-control-visual-size) [&_button]:min-h-(--page-header-control-visual-size) [&_button]:rounded-full [&_[data-icon-only]]:w-(--page-header-control-visual-size) [&_[data-icon-only]]:min-w-(--page-header-control-visual-size) touch:[&_button]:relative touch:[&_button]:after:absolute touch:[&_button]:after:inset-x-0 touch:[&_button]:after:-inset-y-1 touch:[&_button]:after:content-['']",
      className
    )}
    {...props}
  />
)

/** Stands between two controls of a group that do different things. */
export const ControlGroupDivider = ({ className }: { className?: string }) => (
  <span
    aria-hidden
    className={cn('h-4 w-px shrink-0 bg-control-border', className)}
  />
)
