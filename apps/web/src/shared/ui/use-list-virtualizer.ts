import { useLayoutEffect, type RefObject } from 'react'
import { defaultRangeExtractor, useVirtualizer } from '@tanstack/react-virtual'

const initialRect = { width: 0, height: 480 }

export const useListVirtualizer = <TItem extends HTMLElement>({
  scrollRef,
  count,
  enabled,
  estimateSize,
  getItemKey,
  pinnedIndices = [],
  scrollMargin,
  resetKey
}: {
  scrollRef: RefObject<HTMLDivElement | null>
  count: number
  enabled: boolean
  estimateSize: () => number
  getItemKey: (index: number) => string
  pinnedIndices?: number[]
  scrollMargin?: number
  resetKey?: string
}) => {
  useLayoutEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0
  }, [scrollRef, resetKey])

  // eslint-disable-next-line react-hooks/incompatible-library
  return useVirtualizer<HTMLDivElement, TItem>({
    count,
    enabled,
    estimateSize,
    getItemKey,
    getScrollElement: () => scrollRef.current,
    initialRect,
    overscan: 4,
    scrollMargin,
    useFlushSync: false,
    // Keep an active control mounted when the user scrolls it out of view.
    rangeExtractor: range =>
      [
        ...new Set([...defaultRangeExtractor(range), ...pinnedIndices.filter(index => index >= 0 && index < count)])
      ].sort((left, right) => left - right)
  })
}
