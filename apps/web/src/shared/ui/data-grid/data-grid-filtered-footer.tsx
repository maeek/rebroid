'use client'

import { useContext } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { DataGridEmptyContext } from './data-grid-empty-state'

/** While a search or filter narrows the rows, the panel ends with how many match and a way back to all of them. */
export function DataGridFilteredFooter({ count, total }: { count: number; total?: number }) {
  const t = useTranslations('sharedUi.dataGrid')
  const filters = useContext(DataGridEmptyContext)
  if (!filters || !(filters.hasSearch || filters.hasFilters)) return null
  const summary = total === undefined ? t('matching', { count }) : t('matchingOf', { count, total })
  return (
    <div
      data-slot='data-grid-filtered-footer'
      className='flex min-h-10 flex-wrap items-center justify-between gap-2 border-t border-surface-border/50 ps-3 pe-1 pt-1 text-sm text-foreground-muted tabular-nums'
    >
      <span aria-live='polite'>{summary}</span>
      <Button
        type='button'
        variant='ghost'
        size='sm'
        disabled={filters.disabled}
        onClick={() => {
          if (filters.hasSearch) filters.clearSearch()
          filters.clearFilters?.()
        }}
      >
        {t('clearFilters')}
      </Button>
    </div>
  )
}
