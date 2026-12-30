'use client'

import type { ReactNode, Ref } from 'react'
import { cn } from '@/lib/utils'
import styles from '@/shared/ui/page/page-toolbar.module.css'

/** The row above a list: what it shows at the start, and what can be done with the list as a whole at the end. */
export function DataGridToolbar({
  ref,
  scope,
  filter,
  actions,
  refresh,
  view,
  disabled = false
}: {
  ref?: Ref<HTMLDivElement>
  scope?: ReactNode
  filter: ReactNode
  actions?: ReactNode
  refresh?: ReactNode
  /** How the list is shown. */
  view?: ReactNode
  disabled?: boolean
}) {
  return (
    <div
      ref={ref}
      data-slot='data-grid-toolbar'
      aria-busy={disabled || undefined}
      className={cn(styles.toolbar, '[&_button]:transition-none')}
    >
      <fieldset
        className='contents'
        disabled={disabled}
      >
        <div className={styles.toolbarStart}>
          {scope}
          {filter}
        </div>
        <div className={styles.toolbarEnd}>
          {actions}
          {refresh}
          {view}
        </div>
      </fieldset>
    </div>
  )
}
