'use client'

import { createContext, useContext } from 'react'
import { IconArrowDown, IconArrowUp, IconX } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { pagePath } from '@/shared/navigation/path'
import { DataGrid, type DataGridProps } from '@/shared/ui/data-grid/data-grid'
import { ResourceLink } from '@/shared/ui/resource-link'
import type { UserGroup } from '@/shared/contracts/auth-user'
import type { DataGridCellContext, DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'

export type Membership = { id: string; group?: UserGroup; priority: number }
type MembershipActions = {
  disabled: boolean
  membershipCount: number
  onMove: (id: string, offset: number) => void
  onRemove: (id: string) => void
}
const MembershipContext = createContext<MembershipActions | null>(null)
const MembershipIdentityCell = ({ row }: DataGridCellContext<Membership, unknown>) => (
  <div className='grid gap-1'>
    {row.original.group ? (
      <ResourceLink
        href={pagePath('/admin/security/groups/[id]', { id: row.original.id })}
        className='justify-self-start truncate'
      >
        {row.original.group.name}
      </ResourceLink>
    ) : (
      <span className='truncate'>{row.original.id}</span>
    )}
    {row.original.group?.description ? (
      <span className='truncate text-xs text-foreground-muted'>{row.original.group.description}</span>
    ) : null}
  </div>
)
const MembershipActionsCell = ({ row }: DataGridCellContext<Membership, unknown>) => {
  const t = useTranslations('settingsUsers.membership.grid')
  const context = useContext(MembershipContext)
  if (!context) throw new Error('Membership cells require a membership context.')
  const { disabled, membershipCount, onMove, onRemove } = context
  const { id, group, priority } = row.original
  const name = group?.name ?? id
  return (
    <div className='flex items-center gap-1'>
      <Button
        type='button'
        variant='ghost'
        size='icon-sm'
        data-reorder-focus='earlier'
        aria-label={t('moveEarlier', { name })}
        disabled={disabled || priority === 1}
        onClick={() => onMove(id, -1)}
      >
        <IconArrowUp />
      </Button>
      <Button
        type='button'
        variant='ghost'
        size='icon-sm'
        data-reorder-focus='later'
        aria-label={t('moveLater', { name })}
        disabled={disabled || priority === membershipCount}
        onClick={() => onMove(id, 1)}
      >
        <IconArrowDown />
      </Button>
      <Button
        type='button'
        variant='ghost'
        size='icon-sm'
        aria-label={t('remove', { name })}
        disabled={disabled}
        onClick={() => onRemove(id)}
      >
        <IconX />
      </Button>
    </div>
  )
}
const membershipColumns = (t: (key: 'group' | 'priority' | 'actions') => string): DataGridColumnDef<Membership>[] => [
  {
    id: 'group',
    header: t('group'),
    size: 440,
    minSize: 240,
    enableSorting: false,
    enableHiding: false,
    meta: { label: t('group'), compactSlot: 'title', skeleton: { kind: 'stacked' } },
    cell: MembershipIdentityCell
  },
  {
    id: 'priority',
    header: t('priority'),
    size: 96,
    meta: { label: t('priority'), compactSlot: 'details', showCompactLabel: true },
    enableSorting: false,
    enableHiding: false,
    cell: ({ row }) => <span className='tabular-nums text-foreground-muted'>{row.original.priority}</span>
  },
  {
    id: 'actions',
    header: t('actions'),
    size: 180,
    minSize: 180,
    enableResizing: false,
    enableSorting: false,
    enableHiding: false,
    meta: { label: t('actions'), compactSlot: 'details', skeleton: { kind: 'text' } },
    cell: MembershipActionsCell
  }
]
export const GroupMembershipGrid = ({
  disabled,
  membershipCount,
  onMove,
  onRemove,
  ...props
}: Omit<DataGridProps<Membership>, 'columns'> & MembershipActions) => {
  const t = useTranslations('settingsUsers.membership.grid')
  return (
    <MembershipContext.Provider value={{ disabled, membershipCount, onMove, onRemove }}>
      <DataGrid
        {...props}
        columns={membershipColumns(t)}
      />
    </MembershipContext.Provider>
  )
}
