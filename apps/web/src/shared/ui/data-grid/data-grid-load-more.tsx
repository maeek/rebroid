'use client'

import { useEffect, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'

export type DataGridLoadMore = {
  hasMore: boolean
  /** A page is being fetched. */
  loading: boolean
  /** The last page failed; loading stops until the user retries. */
  failed?: boolean
  onLoadMore: () => void
  /** Rows on the server that match, when known: announced as "Showing 150 of 1,204". */
  total?: number
  /** What the rows are, as a plural noun in the active language. Defaults to "rows". */
  itemLabel?: string
}

/**
 * The footer of a growing list's panel: progress, plus a button for keyboards, screen readers and retries. In a
 * page-scrolled grid it also loads the next page as it nears the viewport; windowed grids load from their range.
 */
export function DataGridLoadMoreFooter({
  loadMore,
  loadedCount,
  autoLoad
}: {
  loadMore: DataGridLoadMore
  loadedCount: number
  /** Observe the footer and load when it nears the viewport. */
  autoLoad: boolean
}) {
  const t = useTranslations('sharedUi.dataGrid.loadMore')
  const footerRef = useRef<HTMLDivElement>(null)
  const { hasMore, loading, failed, onLoadMore, total, itemLabel } = loadMore
  const canLoad = hasMore && !loading && !failed

  useEffect(() => {
    const node = footerRef.current
    if (!autoLoad || !canLoad || !node || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) onLoadMore()
      },
      { rootMargin: '0px 0px 640px 0px' }
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [autoLoad, canLoad, onLoadMore])

  if (!hasMore && !failed && total === undefined) return null

  let progress
  if (itemLabel) {
    progress =
      total === undefined
        ? t('showingItems', { loaded: loadedCount, items: itemLabel })
        : t('showingItemsOf', { loaded: loadedCount, total, items: itemLabel })
  } else {
    progress =
      total === undefined
        ? t('showingRows', { loaded: loadedCount })
        : t('showingRowsOf', { loaded: loadedCount, total })
  }

  return (
    <div
      ref={footerRef}
      data-slot='data-grid-load-more'
      className='flex min-h-10 flex-wrap items-center justify-between gap-2 border-t border-surface-border/50 ps-3 pe-1 pt-1 text-sm text-foreground-muted'
    >
      <span
        aria-live='polite'
        aria-atomic='true'
      >
        {failed ? t('failed') : progress}
      </span>
      {failed ? (
        <Button
          type='button'
          variant='outline'
          size='sm'
          onClick={onLoadMore}
        >
          {t('retry')}
        </Button>
      ) : null}
      {!failed && hasMore ? (
        <Button
          type='button'
          variant='ghost'
          size='sm'
          disabled={loading}
          onClick={onLoadMore}
        >
          {loading ? t('loading') : t('action')}
        </Button>
      ) : null}
    </div>
  )
}
