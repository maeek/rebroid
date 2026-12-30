'use client'

import { use, type CSSProperties } from 'react'
import { cn } from '@/lib/utils'
import { useHostColor } from '@/shared/model/hosts/host-colors-context'
import { resourceIcons } from '@/shared/navigation/resource-icons'
import { DataGridCellContext } from './data-grid/data-grid-cell-hint'
import { colorInks } from './machine-icon/machine-color'

/**
 * The name of an agent in its own colour, so rows of several agents tell apart at a glance. Every place that names the
 * agent something runs on uses it. The name always shows: the colour alone never says which one it is.
 */
export const HostName = ({
  hostId,
  name,
  className
}: {
  hostId: string | null | undefined
  name: string
  className?: string
}) => {
  const inks = colorInks(useHostColor(hostId))
  const Icon = resourceIcons.host
  // A grid has a tooltip of its own for a name that it cuts off.
  const inGrid = use(DataGridCellContext)
  return (
    <span
      data-slot='host-name'
      title={inGrid ? undefined : name}
      className={cn(
        'inline-flex max-w-full min-w-0 items-center gap-1.5 align-bottom',
        inks ? 'text-(--host-ink) dark:text-(--host-ink-dark) oled:text-(--host-ink-dark)' : 'text-foreground-muted',
        className
      )}
      style={inks ? ({ '--host-ink': inks.light, '--host-ink-dark': inks.dark } as CSSProperties) : undefined}
    >
      <Icon
        aria-hidden
        className='size-3.5 shrink-0'
      />
      <span className='truncate'>{name}</span>
    </span>
  )
}
