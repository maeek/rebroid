'use client'

import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import pageStyles from './page/page-toolbar.module.css'
import { useListVirtualizer } from './use-list-virtualizer'

export const virtualCardGridThreshold = 32

export const VirtualCardGrid = <TData extends { id: string }>({
  items,
  renderItem,
  label,
  className,
  rowClassName,
  rowGapClassName,
  estimatedRowHeight,
  fillPage = false,
  keepMountedIds,
  resetKey
}: {
  items: TData[]
  renderItem: (item: TData) => ReactNode
  label: string
  className?: string
  rowClassName?: string
  rowGapClassName?: string
  estimatedRowHeight: number
  fillPage?: boolean
  keepMountedIds?: ReadonlySet<string>
  resetKey?: string
}) => {
  'use no memo'

  const t = useTranslations('sharedUi.cardGrid')
  const scrollRef = useRef<HTMLDivElement>(null)
  const [columns, setColumns] = useState(1)
  const [focusedId, setFocusedId] = useState<string>()
  const windowed = items.length > virtualCardGridThreshold

  useLayoutEffect(() => {
    const scroll = scrollRef.current
    if (!scroll || !windowed) return
    const measure = () => {
      const count = Number(getComputedStyle(scroll).getPropertyValue('--grid-columns'))
      setColumns(count || 1)
    }
    measure()
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure)
    observer?.observe(scroll)
    return () => observer?.disconnect()
  }, [windowed])

  const estimateSize = useCallback(() => estimatedRowHeight, [estimatedRowHeight])
  const getItemKey = useCallback((index: number) => `${columns}:${items[index * columns].id}`, [columns, items])
  const pinnedIndices = useMemo(() => {
    if (!focusedId && !keepMountedIds?.size) return []
    return items.flatMap((item, index) =>
      item.id === focusedId || keepMountedIds?.has(item.id) ? [Math.floor(index / columns)] : []
    )
  }, [columns, focusedId, items, keepMountedIds])
  const virtualRows = useListVirtualizer<HTMLDivElement>({
    scrollRef,
    count: Math.ceil(items.length / columns),
    enabled: windowed,
    estimateSize,
    getItemKey,
    pinnedIndices,
    resetKey
  })

  const renderCells = (cells: TData[], start: number) =>
    cells.map((item, index) => (
      <div
        key={item.id}
        role='listitem'
        aria-posinset={windowed ? start + index + 1 : undefined}
        aria-setsize={windowed ? items.length : undefined}
        className='grid min-w-0'
        onFocus={() => setFocusedId(item.id)}
        onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) {
            setFocusedId(current => (current === item.id ? undefined : current))
          }
        }}
      >
        {renderItem(item)}
      </div>
    ))
  const rowClasses = cn('grid grid-cols-[repeat(var(--grid-columns,1),minmax(0,1fr))]', rowClassName)
  if (!items.length) return null

  return (
    <div
      ref={scrollRef}
      role={windowed ? 'region' : undefined}
      aria-label={windowed ? t('scrollArea', { label }) : undefined}
      tabIndex={windowed ? 0 : undefined}
      className={cn(
        className,
        windowed && fillPage && pageStyles.listViewport,
        windowed && 'max-h-[min(70dvh,48rem)] overflow-auto [overflow-anchor:none]'
      )}
    >
      <div
        role='list'
        aria-label={label}
        className={windowed ? 'relative' : rowClasses}
        style={windowed ? { height: virtualRows.getTotalSize() } : undefined}
      >
        {windowed
          ? virtualRows.getVirtualItems().map(row => {
              const start = row.index * columns
              return (
                <div
                  key={row.key}
                  role='presentation'
                  ref={virtualRows.measureElement}
                  data-index={row.index}
                  className={cn(rowClasses, 'absolute top-0 inset-x-0', rowGapClassName)}
                  style={{ transform: `translateY(${row.start}px)` }}
                >
                  {renderCells(items.slice(start, start + columns), start)}
                </div>
              )
            })
          : renderCells(items, 0)}
      </div>
    </div>
  )
}
