'use client'

import { useMemo, useState } from 'react'
import { cutText } from '@rebroid/core/text/cut-text'
import { IconLogout, IconPencil, IconTrash, IconUserCheck, IconUserOff } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { getHslColorFromCharCode, getHslColorFromCharCodeForeground } from '@/lib/hsl-from-text'
import { pagePath } from '@/shared/navigation/path'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridStatus, DataGridTags } from '@/shared/ui/data-grid/data-grid-cells'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { DataGridFilterSelect, dataGridFilterChips } from '@/shared/ui/data-grid/data-grid-filter-select'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useLocalGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { ResourceLink } from '@/shared/ui/resource-link'
import type { UserListEntry, UserGroupOption } from '@/shared/contracts/auth-user'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'
import type { SortingState } from '@tanstack/react-table'

type GroupNames = ReadonlyMap<string, string>

const membershipLabel = (user: UserListEntry, names: GroupNames) =>
  user.groupIds.map(id => names.get(id) ?? id).join(', ')
const defaultSorting = [{ id: 'name', desc: false }]

const sortUsers = (users: UserListEntry[], names: GroupNames, sorting: SortingState) => {
  const activeSorting = sorting.length ? sorting : defaultSorting
  const groupLabels = new Map<UserListEntry, string>()
  if (activeSorting.some(item => item.id === 'groups')) {
    for (const user of users) groupLabels.set(user, membershipLabel(user, names))
  }
  return users.toSorted((left, right) => {
    for (const { id, desc } of activeSorting) {
      let result = 0
      if (id === 'name') result = left.name.localeCompare(right.name)
      if (id === 'groups') result = (groupLabels.get(left) ?? '').localeCompare(groupLabels.get(right) ?? '')
      if (id === 'status') result = Number(left.disabled) - Number(right.disabled)
      if (result) return desc ? -result : result
    }
    return left.id.localeCompare(right.id)
  })
}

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
  const sessionsText = useTranslations('settingsSecurity.sessions')
  const [sorting, setSorting] = useState<SortingState>(defaultSorting)
  const [searchDraft, setSearchDraft] = useState('')
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [mfaFilter, setMfaFilter] = useState('all')
  const candidates = useMemo(() => {
    return users.filter(user => {
      if (statusFilter === 'active' && user.disabled) return false
      if (statusFilter === 'disabled' && !user.disabled) return false
      if (mfaFilter === 'enabled' && !user.mfaEnabled) return false
      if (mfaFilter === 'disabled' && user.mfaEnabled) return false
      return true
    })
  }, [mfaFilter, statusFilter, users])
  const { rows: filteredUsers, searchItems } = useLocalGridSearch(candidates, search, user => ({
    key: user.id,
    title: user.name,
    detail: user.username,
    href: pagePath('/admin/security/users/[id]', { id: user.id })
  }))
  const names = useMemo(() => new Map(groups.map(group => [group.id, group.name])), [groups])
  const sortedUsers = useMemo(() => sortUsers(filteredUsers, names, sorting), [filteredUsers, names, sorting])
  const selectedUsers = sortedUsers.filter(user => selectedIds.has(user.id))

  const columns = useMemo<DataGridColumnDef<UserListEntry>[]>(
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
        accessorFn: user => membershipLabel(user, names),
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

  return (
    <div className='grid gap-3'>
      <DataGridWorkspace
        search={{
          value: searchDraft,
          applied: search,
          scope: 'users',
          placeholder: t('search'),
          items: searchItems,
          onChange: setSearchDraft,
          onSubmit: setSearch
        }}
        filter={{
          content: (
            <>
              <DataGridFilterSelect
                label={t('columns.status')}
                value={statusFilter}
                onChange={setStatusFilter}
                allLabel={t('filters.anyStatus')}
                options={[
                  { value: 'active', label: t('status.active') },
                  { value: 'disabled', label: t('status.disabled') }
                ]}
              />
              <DataGridFilterSelect
                label={t('filters.mfa')}
                value={mfaFilter}
                onChange={setMfaFilter}
                allLabel={t('filters.anyMfa')}
                options={[
                  { value: 'enabled', label: t('filters.mfaEnabled') },
                  { value: 'disabled', label: t('filters.mfaDisabled') }
                ]}
              />
            </>
          ),
          active: dataGridFilterChips([
            { id: 'status', label: t('columns.status'), value: statusFilter, onClear: () => setStatusFilter('all') },
            { id: 'mfa', label: t('filters.mfa'), value: mfaFilter, onClear: () => setMfaFilter('all') }
          ]),
          onReset: () => {
            setStatusFilter('all')
            setMfaFilter('all')
          }
        }}
        selection={{
          count: selectedUsers.length,
          actions: (
            <>
              <Button
                type='button'
                variant='ghost'
                disabled={busyUserId !== null || !selectedUsers.some(user => user.disabled)}
                onClick={() => onEnable(selectedUsers)}
              >
                {t('enableSelected')}
              </Button>
              <Button
                type='button'
                variant='ghost'
                disabled={busyUserId !== null || !selectedUsers.some(user => !user.disabled)}
                onClick={() => onDisable(selectedUsers)}
              >
                {t('disableSelected')}
              </Button>
              <Button
                type='button'
                variant='danger-ghost'
                disabled={busyUserId !== null}
                onClick={() => onDeleteSelected(selectedUsers)}
              >
                <IconTrash className='size-4' />
                {t('deleteSelected')}
              </Button>
            </>
          )
        }}
        disabled={loading}
      >
        <DataGrid
          loading={loading}
          columns={columns}
          data={sortedUsers}
          virtualized={{
            fillPage: true,
            label: t('gridLabel'),
            resetKey: JSON.stringify([search, statusFilter, mfaFilter])
          }}
          getRowId={user => user.id}
          sorting={sorting}
          onSortingChange={setSorting}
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
          rowContextMenu={row => {
            const hasBulkSelection = selectedIds.has(row.original.id) && selectedUsers.length > 1
            return (
              <>
                {hasBulkSelection ? (
                  <>
                    <ContextMenuItem
                      disabled={busyUserId !== null || !selectedUsers.some(user => user.disabled)}
                      onSelect={() => onEnable(selectedUsers)}
                    >
                      {t('enableSelectedCount', { count: selectedUsers.length })}
                    </ContextMenuItem>
                    <ContextMenuItem
                      disabled={busyUserId !== null || !selectedUsers.some(user => !user.disabled)}
                      onSelect={() => onDisable(selectedUsers)}
                    >
                      {t('disableSelectedCount', { count: selectedUsers.length })}
                    </ContextMenuItem>
                    <ContextMenuItem
                      variant='danger'
                      disabled={busyUserId !== null}
                      onSelect={() => onDeleteSelected(selectedUsers)}
                    >
                      <IconTrash className='size-4' />
                      {t('deleteSelectedCount', { count: selectedUsers.length })}
                    </ContextMenuItem>
                    <ContextMenuSeparator />
                  </>
                ) : null}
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
            )
          }}
        />
      </DataGridWorkspace>
    </div>
  )
}
