'use client'

import { useCallback, type RefObject } from 'react'
import { cn } from '@/lib/utils'
import { useListVirtualizer } from '@/shared/ui/use-list-virtualizer'
import { ServiceLogEntryRow } from './service-log-entry'
import type { LogEntryView } from '../model/log-services'

/** One collapsed row; expanded rows are measured as drawn. */
const estimatedEntryHeight = 33
const estimateEntryHeight = () => estimatedEntryHeight
/** Longer lists draw only the rows in view; shorter ones stay whole for the browser's own find. */
const virtualizeFromEntries = 150

/** The filtered entries, newest first. A long list draws only the rows inside `scrollRef`'s view. */
export const ServiceLogEntryList = ({
  label,
  entries,
  scrollRef,
  resetKey,
  expanded,
  reference,
  onToggle
}: {
  label: string
  entries: readonly LogEntryView[]
  /** The element the list scrolls in. */
  scrollRef: RefObject<HTMLDivElement | null>
  /** Returns to the top when it changes, such as when the filters do. */
  resetKey: string
  expanded: ReadonlySet<string>
  reference: Date
  onToggle: (id: string) => void
}) => {
  // The virtualizer changes its answers without changing identity, so this list renders without memoization.
  'use no memo'
  const windowed = entries.length > virtualizeFromEntries
  const getItemKey = useCallback((index: number) => entries[index]?.id ?? String(index), [entries])
  const virtualizer = useListVirtualizer<HTMLLIElement>({
    scrollRef,
    count: entries.length,
    enabled: windowed,
    estimateSize: estimateEntryHeight,
    getItemKey,
    resetKey
  })
  const items = virtualizer.getVirtualItems()
  const indexes = windowed ? items.map(item => item.index) : entries.map((_, index) => index)
  return (
    <div
      className='relative'
      style={windowed ? { height: virtualizer.getTotalSize() } : undefined}
    >
      <ul
        aria-label={label}
        className={cn(windowed && 'absolute inset-x-0 top-0')}
        style={windowed ? { transform: `translateY(${items[0]?.start ?? 0}px)` } : undefined}
      >
        {indexes.map(index => {
          const entry = entries[index]
          return (
            <ServiceLogEntryRow
              key={entry.id}
              ref={windowed ? virtualizer.measureElement : undefined}
              index={index}
              total={entries.length}
              entry={entry}
              expanded={expanded.has(entry.id)}
              reference={reference}
              onToggle={onToggle}
            />
          )
        })}
      </ul>
    </div>
  )
}
