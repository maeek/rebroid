import { IconChevronLeft, IconChevronRight, IconChevronsLeft, IconChevronsRight } from '@tabler/icons-react'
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

  const top = virtualizer.scrollOffset ?? 0
  const height = virtualizer.scrollElement?.clientHeight ?? 0
  const first = virtualizer.getVirtualItemForOffset(top + headerHeight)
  const last = virtualizer.getVirtualItemForOffset(top + height - 1)
  const step = Math.max(1, height - headerHeight)
  const atStart = top <= 1
  const atEnd = virtualizer.isAtEnd(1)
  const controls = [
    { name: 'First rows', icon: IconChevronsLeft, disabled: atStart, move: () => virtualizer.scrollToOffset(0) },
    { name: 'Previous rows', icon: IconChevronLeft, disabled: atStart, move: () => virtualizer.scrollBy(-step) },
    { name: 'Next rows', icon: IconChevronRight, disabled: atEnd, move: () => virtualizer.scrollBy(step) },
    { name: 'Last rows', icon: IconChevronsRight, disabled: atEnd, move: () => virtualizer.scrollToEnd() }
  ]

  return (
    <nav
      aria-label={`${label} row navigation`}
      className='flex shrink-0 items-center justify-between gap-2 px-2 text-xs tabular-nums text-foreground-muted sm:px-4'
    >
      <span>{first && last && `Rows ${first.index + 1}–${last.index + 1} of ${virtualizer.options.count}`}</span>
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
