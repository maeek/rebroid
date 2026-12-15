'use client'

import { IconChevronLeft, IconChevronRight } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'

export function DataGridPagination({
  pageIndex,
  pageSize,
  totalItems,
  itemLabels,
  onPageIndexChange,
  onPrefetchPage,
  loading = false
}: {
  pageIndex: number
  pageSize: number
  totalItems: number
  /** @deprecated English nouns. Without them the count reads as translated "results". */
  itemLabels?: { singular: string; plural: string }
  onPageIndexChange: (pageIndex: number) => void
  /** Called when the pointer or focus reaches "Next", so the next page can load before the click. */
  onPrefetchPage?: (pageIndex: number) => void
  loading?: boolean
}) {
  const t = useTranslations('sharedUi.dataGrid')
  if (!loading && totalItems === 0) return null

  const pageCount = Math.max(Math.ceil(totalItems / pageSize), 1)
  const showNavigation = loading || pageCount > 1
  const firstItem = pageIndex * pageSize + 1
  const lastItem = Math.min((pageIndex + 1) * pageSize, totalItems)
  const hasNext = !loading && pageIndex < pageCount - 1
  const prefetchNext = hasNext && onPrefetchPage ? () => onPrefetchPage(pageIndex + 1) : undefined
  let summary = t('range', { first: firstItem, last: lastItem, total: totalItems })
  if (pageCount === 1) {
    summary = itemLabels
      ? `${totalItems} ${totalItems === 1 ? itemLabels.singular : itemLabels.plural}`
      : t('results', { count: totalItems })
  }

  return (
    <div
      aria-busy={loading || undefined}
      className='flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 px-2 py-1 text-xs tabular-nums text-foreground-muted sm:px-4'
    >
      {/* As tall as the page buttons, so a loading bar and a single-page bar without them match. */}
      <div className='flex min-h-9 items-center touch:min-h-11'>
        {loading ? <Skeleton className='h-5 w-16' /> : summary}
      </div>
      <div className='ml-auto flex min-h-9 items-center gap-1 empty:hidden sm:gap-3'>
        {showNavigation ? (
          <div className='flex items-center sm:gap-2'>
            <Button
              type='button'
              variant='ghost'
              size='icon-md'
              aria-label={t('previousPage')}
              disabled={loading || pageIndex <= 0}
              onClick={() => onPageIndexChange(Math.max(pageIndex - 1, 0))}
            >
              <IconChevronLeft className='size-4' />
            </Button>
            <span className='sr-only sm:not-sr-only sm:flex sm:min-w-20 sm:justify-center'>
              {loading ? <Skeleton className='h-5 w-14' /> : t('page', { page: pageIndex + 1, count: pageCount })}
            </span>
            <Button
              type='button'
              variant='ghost'
              size='icon-md'
              aria-label={t('nextPage')}
              disabled={!hasNext}
              onPointerEnter={prefetchNext}
              onFocus={prefetchNext}
              onClick={() => onPageIndexChange(Math.min(pageIndex + 1, pageCount - 1))}
            >
              <IconChevronRight className='size-4' />
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  )
}
