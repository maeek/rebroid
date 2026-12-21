import type { ReactNode } from 'react'
import { panelSurfaceClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'

/**
 * A table on a resource page: the heading, count and actions sit in a row above it, and the table is
 * its own surface. Tables are never nested inside a field panel.
 */
export const DetailTableSection = ({
  title,
  count,
  actions,
  footer,
  children
}: {
  title: string
  count?: ReactNode
  actions?: ReactNode
  footer?: ReactNode
  children: ReactNode
}) => (
  <section className='grid gap-3'>
    <div className='flex flex-wrap items-center gap-x-2 gap-y-2'>
      <h2 className='text-base font-medium'>{title}</h2>
      {count === undefined ? null : <span className='text-xs text-foreground-muted'>{count}</span>}
      <span className='flex-1' />
      {actions}
    </div>
    <div className={cn(panelSurfaceClassName, 'overflow-hidden')}>{children}</div>
    {footer ? <div className='text-xs text-foreground-muted'>{footer}</div> : null}
  </section>
)
