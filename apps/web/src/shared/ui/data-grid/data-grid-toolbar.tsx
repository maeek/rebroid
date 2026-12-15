'use client'

import { type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import styles from '@/shared/ui/page/page-toolbar.module.css'

type DataGridToolbarProps = {
  filterControl?: ReactNode
  searchActions?: ReactNode
  selectedCount?: number
  actions?: ReactNode
  refresh?: ReactNode
  disabled?: boolean
  layout?: 'spread' | 'compact'
}

export function DataGridToolbar({
  filterControl,
  searchActions,
  selectedCount = 0,
  actions,
  refresh,
  disabled = false,
  layout = 'spread'
}: DataGridToolbarProps) {
  const t = useTranslations('sharedUi.dataGrid')
  return (
    <div
      aria-busy={disabled || undefined}
      className={cn(
        styles.controls,
        'flex flex-wrap items-end gap-x-4 gap-y-2',
        layout === 'spread' && 'justify-between'
      )}
    >
      <fieldset
        className='contents'
        disabled={disabled}
      >
        <div className={styles.tools}>
          <div className={cn(styles.searchControls, 'flex min-w-0 items-center gap-2 empty:hidden')}>
            {filterControl}
            {searchActions}
          </div>
          <div
            className={cn(
              styles.actions,
              layout === 'spread' && 'ms-auto',
              'flex max-w-full shrink-0 flex-wrap items-center gap-2 empty:hidden sm:justify-end sm:gap-3'
            )}
          >
            {selectedCount > 0 ? (
              <span className='text-sm text-foreground-muted'>{t('selected', { count: selectedCount })}</span>
            ) : null}
            {actions}
          </div>
        </div>
        {refresh ? <div className={styles.refresh}>{refresh}</div> : null}
      </fieldset>
    </div>
  )
}
