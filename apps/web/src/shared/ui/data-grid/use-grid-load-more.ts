import { useEffect, type RefObject } from 'react'
import type { DataGridLoadMore } from './data-grid-load-more'

/**
 * Asks for the next page as the end of the rows comes near: a windowed grid once its last rendered rows are in range,
 * and rows that scroll inside the panel when their viewport nears its end, including when they don't fill it.
 */
export function useGridLoadMore({
  loadMore,
  nearEnd,
  windowed,
  contained,
  viewportRef
}: {
  loadMore?: DataGridLoadMore
  nearEnd: boolean
  windowed: boolean
  contained: boolean
  viewportRef: RefObject<HTMLDivElement | null>
}) {
  const canLoadMore = Boolean(loadMore?.hasMore && !loadMore.loading && !loadMore.failed)
  const onLoadMore = loadMore?.onLoadMore
  useEffect(() => {
    if (nearEnd && canLoadMore) onLoadMore?.()
  }, [nearEnd, canLoadMore, onLoadMore])
  useEffect(() => {
    const viewport = viewportRef.current
    if (windowed || !contained || !canLoadMore || !viewport) return
    const check = () => {
      if (viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < 640) onLoadMore?.()
    }
    check()
    viewport.addEventListener('scroll', check, { passive: true })
    return () => viewport.removeEventListener('scroll', check)
  }, [windowed, contained, canLoadMore, onLoadMore, viewportRef])
}
