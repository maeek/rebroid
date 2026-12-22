'use client'

import {
  IconChevronRight,
  IconDatabaseCog,
  IconEye,
  IconServer2,
  IconTopologyStar3,
  type Icon
} from '@tabler/icons-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { RowActionButton } from '@/components/ui/row-actions'
import { cn } from '@/lib/utils'
import { DataGridStatus } from '@/shared/ui/data-grid/data-grid-cells'
import { ResourceLink } from '@/shared/ui/resource-link'
import type { MachineStateTone } from '@/shared/model/machines/machine-state-tone'
import type { Route } from 'next'

/**
 * The first cell of a row sets its height, as Docker's two-line name cells do. Single-line cells would otherwise
 * draw the grid in compact density whatever the user chose; the compact density still wins over this minimum.
 */
export const vmGridPrimaryCell = 'grid min-h-10 grid-cols-[minmax(0,1fr)] content-center'

/** A machine or host state as the dot and word Docker's grids use. States still changing pulse. */
export const VmStateStatus = ({ tone, label }: { tone: MachineStateTone; label: string }) => (
  <DataGridStatus
    tone={tone === 'muted' ? 'neutral' : tone}
    pulse={tone === 'info'}
    title={label}
  >
    {label}
  </DataGridStatus>
)

/** The chevron at the end of a row that opens the row's page. */
export const VmRowOpenAction = ({ label, href }: { label: string; href: Route }) => {
  const router = useRouter()
  return (
    <RowActionButton
      label={label}
      onClick={() => router.push(href)}
    >
      <IconChevronRight className='size-4' />
    </RowActionButton>
  )
}

/** The row menu's entry that opens the row's page. */
export const VmOpenMenuItem = ({ label, href }: { label: string; href: Route }) => (
  <ContextMenuItem asChild>
    <Link href={href}>
      <IconEye className='size-4' />
      {label}
    </Link>
  </ContextMenuItem>
)

/** The icons the navigation gives each kind of virtual-machine resource. */
export const vmResourceIcons = {
  host: IconServer2,
  network: IconTopologyStar3,
  pool: IconDatabaseCog
} as const satisfies Record<string, Icon>

/**
 * The icon tile of a network, storage pool or host, as machines show their OS icon: small in a grid row, large
 * beside a page title.
 */
export const VmResourceTile = ({ icon: Glyph, size = 'row' }: { icon: Icon; size?: 'row' | 'page' }) => (
  <span
    aria-hidden
    className={cn(
      'inline-flex shrink-0 items-center justify-center bg-primary/12 text-primary',
      size === 'page' ? 'size-14 rounded-[24%]' : 'size-6 rounded-[0.4rem]'
    )}
  >
    <Glyph className={size === 'page' ? 'size-8' : 'size-4'} />
  </span>
)

/** A row's name as a link to its page, after its icon tile, as the machines grid shows machines. */
export const VmNameCell = ({ icon, href, name }: { icon: Icon; href: Route; name: string }) => (
  <span className='flex min-w-0 items-center gap-2'>
    <VmResourceTile icon={icon} />
    <ResourceLink
      href={href}
      className='truncate font-medium'
    >
      {name}
    </ResourceLink>
  </span>
)
