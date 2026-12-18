'use client'

import { IconChevronRight, IconEye } from '@tabler/icons-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { RowActionButton } from '@/components/ui/row-actions'
import { DataGridStatus } from '@/shared/ui/data-grid/data-grid-cells'
import type { MachineStateTone } from '@/shared/model/machines/machine-state-tone'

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
export const VmRowOpenAction = ({ label, href }: { label: string; href: string }) => {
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
export const VmOpenMenuItem = ({ label, href }: { label: string; href: string }) => (
  <ContextMenuItem asChild>
    <Link href={href}>
      <IconEye className='size-4' />
      {label}
    </Link>
  </ContextMenuItem>
)
