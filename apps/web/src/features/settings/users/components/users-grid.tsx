'use client'

import { useMemo } from 'react'
import { cutText } from '@rebroid/core/text/cut-text'
import { IconLogout, IconPencil, IconTrash, IconUserCheck, IconUserOff } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { getHslColorFromCharCode, getHslColorFromCharCodeForeground } from '@/lib/hsl-from-text'
import { pagePath } from '@/shared/navigation/path'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridStatus, DataGridTags } from '@/shared/ui/data-grid/data-grid-cells'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { DataGridFilterSelect, dataGridFilterChips } from '@/shared/ui/data-grid/data-grid-filter-select'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useAddressFilters } from '@/shared/ui/data-grid/use-address-filters'
import { useGridDetails } from '@/shared/ui/data-grid/use-grid-details'
import { useAddressGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { ResourceLink } from '@/shared/ui/resource-link'
import type { UserListEntry, UserGroupOption } from '@/shared/contracts/auth-user'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'

type GroupNames = ReadonlyMap<string, string>
/** The names of the groups are part of the row, so the grid sorts again when a group is renamed. */
type UserRow = UserListEntry & { membership: string }

const membershipLabel = (user: UserListEntry, names: GroupNames) =>
  user.groupIds.map(id => names.get(id) ?? id).join(', ')

const defaultSorting = [{ id: 'name', desc: false }]

const UserIdentity = ({ user }: { user: UserListEntry }) => (
  <ResourceLink href={pagePath('/admin/security/users/[id]', { id: user.id })}>
    <div className='flex min-w-0 items-center gap-3'>
      <Avatar className='size-9'>
        <AvatarImage src={user.avatarDataUrl ?? ''} />
        <AvatarFallback
          style={{
            backgroundColor: getHslColorFromCharCode(user.name),
            color: getHslColorFromCharCodeForeground(user.name)
          }}
        >
          {cutText(user.name, 2).toUpperCase()}
        </AvatarFallback>
      </Avatar>
      <div className='min-w-0'>
        <div className='truncate font-medium'>{user.name}</div>
        <div className='truncate text-xs text-foreground-muted'>{user.username}</div>
      </div>
    </div>
  </ResourceLink>
)

const GroupBadges = ({ user, names }: { user: UserListEntry; names: GroupNames }) => (
  <DataGridTags
    items={user.groupIds.map(groupId => {
      const label = names.get(groupId) ?? groupId
      return {
        key: groupId,
        label,
        node: (
          <ResourceLink href={pagePath('/admin/security/groups/[id]', { id: groupId })}>
            <Badge
              variant='neutral'
              className='max-w-full truncate text-primary hover:underline'
            >
              {label}
            </Badge>
          </ResourceLink>
        )
      }
    })}
  />
)

const UserStatus = ({ user, busy }: { user: UserListEntry; busy: boolean }) => {
  const t = useTranslations('settingsUsers.userList')
  return (
    <div
      aria-busy={busy}
      className='flex min-w-0 items-center gap-2'
    >
      {busy ? (
        <DataGridStatus pulse>{t('updating')}</DataGridStatus>
      ) : (
        <DataGridStatus tone={user.disabled ? 'neutral' : 'success'}>
          {user.disabled ? t('status.disabled') : t('status.active')}
        </DataGridStatus>
      )}
      {user.passwordChangeRequired ? (
        <Badge
          variant='warning'
          className='truncate'
        >
          {t('passwordChange')}
        </Badge>
      ) : null}
    </div>
  )
}

const filterChoices = { status: ['active', 'disabled'], mfa: ['enabled', 'disabled'] } as const

export const UsersGrid = ({
  users,
  loading = false,
  groups,
  busyUserId,
  selectedIds,
  setSelectedIds,
  onDisable,
  onEnable,
  onSignOut,
  onDelete,
  onDeleteSelected
}: {
  loading?: boolean
  users: UserListEntry[]
  groups: UserGroupOption[]
  busyUserId: string | null
  selectedIds: Set<string>
  setSelectedIds: React.Dispatch<React.SetStateAction<Set<string>>>
  onDisable: (users: UserListEntry[]) => void
  onEnable: (users: UserListEntry[]) => void
  onSignOut: (user: UserListEntry) => void
  onDelete: (user: UserListEntry) => void
  onDeleteSelected: (users: UserListEntry[]) => void
}) => {
  const t = useTranslations('settingsUsers.userList')
  const details = useGridDetails()
  const sessionsText = useTranslations('settingsSecurity.sessions')
  const { filters, setFilters, resetFilters } = useAddressFilters(filterChoices)
  const { status: statusFilter, mfa: mfaFilter } = filters
  const names = useMemo(() => new Map(groups.map(group => [group.id, group.name])), [groups])
  // Users that sort alike keep this order by ID.
  const rows = useMemo(
    () =>
      users
        .map((user): UserRow => ({ ...user, membership: membershipLabel(user, names) }))
        .sort((left, right) => left.id.localeCompare(right.id)),
    [names, users]
  )
  const candidates = useMemo(() => {
    return rows.filter(user => {
      if (statusFilter === 'active' && user.disabled) return false
      if (statusFilter === 'disabled' && !user.disabled) return false
      if (mfaFilter === 'enabled' && !user.mfaEnabled) return false
      if (mfaFilter === 'disabled' && user.mfaEnabled) return false
      return true
    })
  }, [mfaFilter, rows, statusFilter])
  const { rows: visibleUsers, search } = useAddressGridSearch(candidates, user => ({
    key: user.id,
    title: user.name,
    detail: user.username,
    href: pagePath('/admin/security/users/[id]', { id: user.id })
  }))
  // By name, as the dialogs list them.
  const selectedUsers = visibleUsers
    .filter(user => selectedIds.has(user.id))
    .toSorted((left, right) => left.name.localeCompare(right.name))

  const columns = useMemo<DataGridColumnDef<UserRow>[]>(
    () => [
      {
        id: 'name',
        accessorFn: user => user.name,
        header: t('columns.user'),
        size: 320,
        enableHiding: false,
        meta: { compactSlot: 'title', label: t('columns.user'), skeleton: { kind: 'stacked' } },
        cell: ({ row }) => <UserIdentity user={row.original} />
      },
      {
        id: 'groups',
        accessorFn: user => user.membership,
        header: t('columns.groups'),
        size: 288,
        meta: { compactSlot: 'details', label: t('columns.groups'), skeleton: { kind: 'text', width: 'w-36' } },
        cell: ({ row }) => (
          <GroupBadges
            user={row.original}
            names={names}
          />
        )
      },
      {
        id: 'status',
        accessorFn: user => user.disabled,
        header: t('columns.status'),
        size: 220,
        meta: { compactSlot: 'status', label: t('columns.status'), skeleton: { kind: 'badge' } },
        cell: ({ row }) => (
          <UserStatus
            user={row.original}
            busy={busyUserId === row.original.id}
          />
        )
      }
    ],
    [busyUserId, names, t]
  )

  const statusOptions = [
    { value: 'active', label: t('status.active') },
    { value: 'disabled', label: t('status.disabled') }
  ]
  const mfaOptions = [
    { value: 'enabled', label: t('filters.mfaEnabled') },
    { value: 'disabled', label: t('filters.mfaDisabled') }
  ]

  return (
    <div className='grid gap-3'>
      <DataGridWorkspace
        search={{
          ...search,
          scope: 'users',
          placeholder: t('search')
        }}
        filter={{
          content: (
            <>
              <DataGridFilterSelect
                label={t('columns.status')}
                value={statusFilter}
                onChange={status => setFilters({ status })}
                allLabel={t('filters.anyStatus')}
                options={statusOptions}
              />
              <DataGridFilterSelect
                label={t('filters.mfa')}
                value={mfaFilter}
                onChange={mfa => setFilters({ mfa })}
                allLabel={t('filters.anyMfa')}
                options={mfaOptions}
              />
            </>
          ),
          active: dataGridFilterChips([
            {
              id: 'status',
              label: t('columns.status'),
              value: statusFilter,
              valueLabel: statusOptions.find(({ value }) => value === statusFilter)?.label,
              onClear: () => setFilters({ status: 'all' })
            },
            {
              id: 'mfa',
              label: t('filters.mfa'),
              value: mfaFilter,
              valueLabel: mfaOptions.find(({ value }) => value === mfaFilter)?.label,
              onClear: () => setFilters({ mfa: 'all' })
            }
          ]),
          onReset: resetFilters
        }}
        selection={{
          count: selectedUsers.length,
          bulkActions: [
            {
              id: 'enable',
              icon: IconUserCheck,
              label: t('enableSelected'),
              menuLabel: t('enableSelectedCount', { count: selectedUsers.length }),
              disabled: busyUserId !== null || !selectedUsers.some(user => user.disabled),
              onSelect: () => onEnable(selectedUsers)
            },
            {
              id: 'disable',
              icon: IconUserOff,
              label: t('disableSelected'),
              menuLabel: t('disableSelectedCount', { count: selectedUsers.length }),
              disabled: busyUserId !== null || !selectedUsers.some(user => !user.disabled),
              onSelect: () => onDisable(selectedUsers)
            },
            {
              id: 'delete',
              icon: IconTrash,
              label: t('deleteSelected'),
              menuLabel: t('deleteSelectedCount', { count: selectedUsers.length }),
              tone: 'danger',
              disabled: busyUserId !== null,
              onSelect: () => onDeleteSelected(selectedUsers)
            }
          ]
        }}
        disabled={loading}
      >
        <DataGrid
          loading={loading}
          columns={columns}
          data={visibleUsers}
          virtualized={{
            fillPage: true,
            label: t('gridLabel'),
            resetKey: JSON.stringify([search.applied, statusFilter, mfaFilter])
          }}
          getRowId={user => user.id}
          rowDetails={{
            state: details,
            getLabel: user => user.name,
            getHref: user => pagePath('/admin/security/users/[id]', { id: user.id })
          }}
          sorting={defaultSorting}
          selection={{
            disabled: loading,
            selectedIds,
            onSelectedIdsChange: setSelectedIds
          }}
          minWidth='64rem'
          emptyState={
            <DataGridEmptyState
              artwork='accounts'
              artworkSize='page'
              title={t('emptyTitle')}
              description={t('emptyDescription')}
            />
          }
          rowContextMenu={row => (
            <>
              <ContextMenuItem asChild>
                <Link href={pagePath('/admin/security/users/[id]', { id: row.original.id })}>
                  <IconPencil className='size-4' />
                  {t('edit')}
                </Link>
              </ContextMenuItem>
              <ContextMenuItem
                disabled={busyUserId !== null}
                onSelect={() => {
                  if (row.original.disabled) onEnable([row.original])
                  else onDisable([row.original])
                }}
              >
                {row.original.disabled ? <IconUserCheck className='size-4' /> : <IconUserOff className='size-4' />}
                {row.original.disabled ? t('enable') : t('disable')}
              </ContextMenuItem>
              <ContextMenuItem
                disabled={busyUserId !== null}
                onSelect={() => onSignOut(row.original)}
              >
                <IconLogout className='size-4' />
                {sessionsText('signOutAll')}
              </ContextMenuItem>
              <ContextMenuSeparator />
              <ContextMenuItem
                variant='danger'
                disabled={busyUserId !== null}
                onSelect={() => onDelete(row.original)}
              >
                <IconTrash className='size-4' />
                {t('delete')}
              </ContextMenuItem>
            </>
          )}
        />
      </DataGridWorkspace>
    </div>
  )
}
