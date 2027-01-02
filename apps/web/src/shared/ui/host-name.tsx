'use client'

import { use, type CSSProperties } from 'react'
import Link from 'next/link'
import { cn } from '@/lib/utils'
import { useHostColor, useHostHref } from '@/shared/model/hosts/host-colors-context'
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
  className,
  linked = false,
  onFollow
}: {
  hostId: string | null | undefined
  name: string
  className?: string
  /** Opens the agent's page, for an account that may. For pages and details, not for lists, filters and pickers. */
  linked?: boolean
  /** Runs when the link is followed, such as to close what it stands in. */
  onFollow?: () => void
}) => {
  const inks = colorInks(useHostColor(hostId))
  const hrefOf = useHostHref()
  const href = linked ? hrefOf(hostId) : null
  const Icon = resourceIcons.host
  // A grid has a tooltip of its own for a name that it cuts off.
  const inGrid = use(DataGridCellContext)
  const look = {
    'data-slot': 'host-name',
    title: inGrid ? undefined : name,
    className: cn(
      'inline-flex max-w-full min-w-0 items-center gap-1.5 align-bottom',
      inks
        ? 'text-(--host-ink) dark:text-[color-mix(in_oklab,var(--host-ink-dark),white_var(--host-ink-lift,0%))] oled:text-(--host-ink-dark)'
        : 'text-foreground-muted',
      href &&
        'rounded-control underline-offset-4 hover:underline focus-visible:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
      className
    ),
    style: inks ? ({ '--host-ink': inks.light, '--host-ink-dark': inks.dark } as CSSProperties) : undefined
  }
  const content = (
    <>
      <Icon
        aria-hidden
        className='size-3.5 shrink-0'
      />
      <span className='truncate'>{name}</span>
    </>
  )
  if (!href) return <span {...look}>{content}</span>
  return (
    <Link
      {...look}
      href={href}
      onClick={onFollow}
    >
      {content}
    </Link>
  )
}
