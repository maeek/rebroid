'use client'

import { createContext, useContext, type ReactNode } from 'react'
import { IconCheckbox } from '@tabler/icons-react'
import { cn } from '@/lib/utils'
import styles from '@/shared/ui/page/page-toolbar.module.css'

export const DataGridSelectionContext = createContext<ReactNode>(null)

export function DataGridSelectionSlot() {
  return useContext(DataGridSelectionContext)
}

export function DataGridSelectionBar({
  active,
  count,
  idle = 'Select rows for bulk actions',
  sticky = false,
  floating = false,
  toggle,
  heading,
  children
}: {
  active: boolean
  count: number
  idle?: ReactNode
  sticky?: boolean
  /** Grids: no idle hint; while rows are selected the bar floats at the bottom of the screen. */
  floating?: boolean
  toggle?: ReactNode
  heading?: ReactNode
  children: ReactNode
}) {
  if (floating)
    return (
      <div
        role='group'
        aria-label='Selection actions'
        data-active={active || undefined}
        className={cn(styles.floatingSelectionBar, !active && 'sr-only')}
      >
        <span
          aria-live='polite'
          aria-atomic='true'
          className='shrink-0 ps-1 text-sm tabular-nums'
        >
          {active ? `${count} selected` : ''}
        </span>
        {active && <div className={styles.selectionActions}>{children}</div>}
      </div>
    )
  return (
    <div
      role='group'
      aria-label='Selection actions'
      data-active={active || undefined}
      className={cn(
        styles.selectionBar,
        toggle && styles.compactSelectionBar,
        // Hick's law: on phones the idle hint is one more thing to read beside the row checkboxes, so it waits for a selection.
        !active && !toggle && !heading && 'max-sm:hidden',
        active && sticky && 'max-sm:sticky max-sm:top-0 max-sm:z-10'
      )}
    >
      {heading}
      {!heading && !toggle && (
        <IconCheckbox
          aria-hidden
          className='size-4 shrink-0'
        />
      )}
      <span
        aria-live='polite'
        aria-atomic='true'
        className='shrink-0 text-sm tabular-nums empty:sr-only'
      >
        {active ? `${count} selected` : idle}
      </span>
      {active && <div className={styles.selectionActions}>{children}</div>}
      {toggle}
    </div>
  )
}
