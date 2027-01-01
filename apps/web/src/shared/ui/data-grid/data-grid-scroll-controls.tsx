import { useLayoutEffect, useState } from 'react'
import { IconChevronLeft, IconChevronRight, IconChevronsLeft, IconChevronsRight } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import type { Virtualizer } from '@tanstack/react-virtual'

export function DataGridScrollControls({
  virtualizer,
  headerHeight,
  label
}: {
  virtualizer: Virtualizer<HTMLDivElement, HTMLTableRowElement>
  headerHeight: number
  label: string
}) {
  'use no memo'

  const t = useTranslations('sharedUi.dataGrid.scroll')
  const [endReached, setEndReached] = useState(0)
  // The scroll can settle before the last rows are on the page. When they are taller than estimated the end moves
  // on, so once they are rendered the list goes the rest of the way.
  const scrollToEnd = () =>
    virtualizer.scrollToEnd({
      onSettled: reached => {
        if (reached) setEndReached(count => count + 1)
      }
    })
  useLayoutEffect(() => {
    if (endReached && !virtualizer.isAtEnd(1)) scrollToEnd()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once for every settled scroll
  }, [endReached])

  const top = virtualizer.scrollOffset ?? 0
  const height = virtualizer.scrollElement?.clientHeight ?? 0
  const first = virtualizer.getVirtualItemForOffset(top + headerHeight)
  const last = virtualizer.getVirtualItemForOffset(top + height - 1)
  const step = Math.max(1, height - headerHeight)
  const atStart = top <= 1
  const atEnd = virtualizer.isAtEnd(1)
  const controls = [
    { name: t('first'), icon: IconChevronsLeft, disabled: atStart, move: () => virtualizer.scrollToOffset(0) },
    { name: t('previous'), icon: IconChevronLeft, disabled: atStart, move: () => virtualizer.scrollBy(-step) },
    { name: t('next'), icon: IconChevronRight, disabled: atEnd, move: () => virtualizer.scrollBy(step) },
    { name: t('last'), icon: IconChevronsRight, disabled: atEnd, move: scrollToEnd }
  ]

  return (
    <nav
      data-slot='data-grid-scroll-controls'
      aria-label={t('navigation', { label })}
      className='flex shrink-0 items-center justify-between gap-2 px-2 text-xs tabular-nums text-foreground-muted sm:px-4'
    >
      <span>
        {first &&
          last &&
          t('range', { first: first.index + 1, last: last.index + 1, total: virtualizer.options.count })}
      </span>
      <div className='flex gap-1'>
        {controls.map(({ name, icon: Icon, disabled, move }) => (
          <Button
            key={name}
            type='button'
            variant='ghost'
            size='icon-md'
            className='touch:size-11'
            aria-label={name}
            title={name}
            disabled={disabled}
            onClick={move}
          >
            <Icon className='size-4' />
          </Button>
        ))}
      </div>
    </nav>
  )
}
