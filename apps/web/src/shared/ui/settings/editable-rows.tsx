'use client'

import type { ReactNode } from 'react'
import { IconTrash } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/** A compact table of editable rows inside a settings panel, with a header row and an empty state. */
export const EditableRows = ({
  columns,
  empty,
  children,
  footer
}: {
  columns: { label: string; className?: string }[]
  empty: string
  children: ReactNode[]
  footer?: ReactNode
}) => (
  <div className='grid min-w-0 gap-2'>
    {children.length === 0 ? (
      <p className='rounded-control border border-dashed border-surface-border/70 px-3 py-4 text-center text-xs text-foreground-muted'>
        {empty}
      </p>
    ) : (
      <div
        role='table'
        className='grid min-w-0 gap-1.5'
      >
        <div
          role='row'
          className='hidden gap-2 px-0.5 text-xs font-medium text-foreground-muted @min-[40rem]/settings-panel:flex'
        >
          {columns.map(column => (
            <span
              key={column.label}
              role='columnheader'
              className={cn('min-w-0 flex-1', column.className)}
            >
              {column.label}
            </span>
          ))}
          <span
            aria-hidden='true'
            className='w-8 shrink-0'
          />
        </div>
        {children}
      </div>
    )}
    {footer}
  </div>
)

/** One editable row: its cells wrap under each other in a narrow panel. */
export const EditableRow = ({ children, className }: { children: ReactNode; className?: string }) => (
  <div
    role='row'
    className={cn(
      'flex min-w-0 flex-wrap items-start gap-2 @min-[40rem]/settings-panel:flex-nowrap',
      // Wrapped rows look alike, so a line parts each from the one above. The first child is the row of headings.
      '@max-[40rem]/settings-panel:nth-[n+3]:mt-2 @max-[40rem]/settings-panel:nth-[n+3]:border-t @max-[40rem]/settings-panel:nth-[n+3]:border-surface-border @max-[40rem]/settings-panel:nth-[n+3]:pt-3',
      className
    )}
  >
    {children}
  </div>
)

/** A cell of an editable row with the error of its value under it. */
export const EditableCell = ({
  children,
  label,
  error,
  className
}: {
  children: ReactNode
  /** The heading of its column, shown above the value where the panel is too narrow for a row of headings. */
  label?: string
  error?: string
  className?: string
}) => (
  <div
    role='cell'
    className={cn('grid min-w-0 flex-1 basis-40 gap-1', className)}
  >
    {label ? (
      <span
        aria-hidden='true'
        className='px-0.5 text-xs text-foreground-muted @min-[40rem]/settings-panel:hidden'
      >
        {label}
      </span>
    ) : null}
    {children}
    {error ? <span className='text-xs text-danger'>{error}</span> : null}
  </div>
)

/** Takes an editable row out of its list. */
export const RemoveRowButton = ({
  label,
  disabled,
  onClick
}: {
  label: string
  disabled?: boolean
  onClick: () => void
}) => (
  <Button
    type='button'
    variant='ghost'
    size='icon-md'
    aria-label={label}
    className='shrink-0 text-foreground-muted hover:text-danger'
    disabled={disabled}
    onClick={onClick}
  >
    <IconTrash className='size-4' />
  </Button>
)
