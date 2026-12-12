'use client'

import { useMemo, useState } from 'react'
import { IconTrash } from '@tabler/icons-react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { FormField } from '@/components/ui/form-field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridStatus, DataGridTags } from '@/shared/ui/data-grid/data-grid-cells'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useLocalGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { ResourceLink } from '@/shared/ui/resource-link'
import { getHslColorFromCharCode, getHslColorFromCharCodeForeground } from '@/utils/hsl-from-text'
import type { UserListEntry, UserGroupOption } from '@/shared/contracts/auth-user'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'
import type { SortingState } from '@tanstack/react-table'
import styles from '@/shared/ui/data-grid/data-grid-table.module.css'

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
  <ResourceLink href={`/security/users/${user.id}`}>
    <div className='flex min-w-0 items-center gap-3'>
      <Avatar className='size-9'>
        <AvatarImage src={user.avatarDataUrl ?? ''} />
        <AvatarFallback
          style={{
            backgroundColor: getHslColorFromCharCode(user.name),
            color: getHslColorFromCharCodeForeground(user.name)
          }}
        >
          {user.name.slice(0, 2).toUpperCase()}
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
          <ResourceLink href={`/security/groups/${groupId}`}>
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

const UserStatus = ({ user, busy }: { user: UserListEntry; busy: boolean }) => (
  <div
    aria-busy={busy}
    className={`flex flex-wrap items-center gap-2 ${styles.settingsStack}`}
  >
    {busy ? (
      <DataGridStatus pulse>Updating…</DataGridStatus>
    ) : (
      <DataGridStatus tone={user.disabled ? 'neutral' : 'success'}>
        {user.disabled ? 'Disabled' : 'Active'}
      </DataGridStatus>
    )}
    {user.passwordChangeRequired ? <Badge variant='warning'>Password change</Badge> : null}
  </div>
)

export const UsersGrid = ({
  users,
  loading = false,
  groups,
  busyUserId,
  selectedIds,
  setSelectedIds,
  onDisable,
  onEnable,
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
  onDelete: (user: UserListEntry) => void
  onDeleteSelected: (users: UserListEntry[]) => void
}) => {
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
    href: `/security/users/${encodeURIComponent(user.id)}`
  }))
  const names = useMemo(() => new Map(groups.map(group => [group.id, group.name])), [groups])
  const sortedUsers = useMemo(() => sortUsers(filteredUsers, names, sorting), [filteredUsers, names, sorting])
  const selectedUsers = sortedUsers.filter(user => selectedIds.has(user.id))

  const columns = useMemo<DataGridColumnDef<UserListEntry>[]>(
    () => [
      {
        id: 'name',
        accessorFn: user => user.name,
        header: 'User',
        size: 320,
        enableHiding: false,
        meta: { compactSlot: 'title', label: 'User', skeleton: { kind: 'stacked' } },
        cell: ({ row }) => <UserIdentity user={row.original} />
      },
      {
        id: 'groups',
        accessorFn: user => membershipLabel(user, names),
        header: 'Groups',
        size: 288,
        meta: { compactSlot: 'details', label: 'Groups', skeleton: { kind: 'text', width: 'w-36' } },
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
        header: 'Status',
        size: 220,
        meta: { compactSlot: 'status', label: 'Status', skeleton: { kind: 'badge' } },
        cell: ({ row }) => (
          <UserStatus
            user={row.original}
            busy={busyUserId === row.original.id}
          />
        )
      }
    ],
    [busyUserId, names]
  )

  return (
    <div className='grid gap-3'>
      <DataGridWorkspace
        search={{
          value: searchDraft,
          applied: search,
          placeholder: 'Search users',
          items: searchItems,
          onChange: setSearchDraft,
          onSubmit: setSearch
        }}
        filter={{
          content: (
            <>
              <FormField
                label='Status'
                layout='vertical'
              >
                <Select
                  value={statusFilter}
                  onValueChange={setStatusFilter}
                >
                  <SelectTrigger className='w-full'>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value='all'>Any status</SelectItem>
                    <SelectItem value='active'>Active</SelectItem>
                    <SelectItem value='disabled'>Disabled</SelectItem>
                  </SelectContent>
                </Select>
              </FormField>
              <FormField
                label='MFA'
                layout='vertical'
              >
                <Select
                  value={mfaFilter}
                  onValueChange={setMfaFilter}
                >
                  <SelectTrigger className='w-full'>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value='all'>Any MFA state</SelectItem>
                    <SelectItem value='enabled'>Enabled</SelectItem>
                    <SelectItem value='disabled'>Disabled</SelectItem>
                  </SelectContent>
                </Select>
              </FormField>
            </>
          ),
          active: [
            ...(statusFilter !== 'all'
              ? [{ id: 'status', label: 'Status', value: statusFilter, onRemove: () => setStatusFilter('all') }]
              : []),
            ...(mfaFilter !== 'all'
              ? [{ id: 'mfa', label: 'MFA', value: mfaFilter, onRemove: () => setMfaFilter('all') }]
              : [])
          ],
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
                Enable selected
              </Button>
              <Button
                type='button'
                variant='ghost'
                disabled={busyUserId !== null || !selectedUsers.some(user => !user.disabled)}
                onClick={() => onDisable(selectedUsers)}
              >
                Disable selected
              </Button>
              <Button
                type='button'
                variant='danger-ghost'
                disabled={busyUserId !== null}
                onClick={() => onDeleteSelected(selectedUsers)}
              >
                <IconTrash className='size-4' />
                Delete selected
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
          virtualized={{ fillPage: true, label: 'Users', resetKey: JSON.stringify([search, statusFilter, mfaFilter]) }}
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
              title='No users yet'
              description='Add a user to grant access to the platform.'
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
                      Enable selected ({selectedUsers.length})
                    </ContextMenuItem>
                    <ContextMenuItem
                      disabled={busyUserId !== null || !selectedUsers.some(user => !user.disabled)}
                      onSelect={() => onDisable(selectedUsers)}
                    >
                      Disable selected ({selectedUsers.length})
                    </ContextMenuItem>
                    <ContextMenuItem
                      className='text-danger focus:text-danger'
                      disabled={busyUserId !== null}
                      onSelect={() => onDeleteSelected(selectedUsers)}
                    >
                      <IconTrash className='size-4' />
                      Delete selected ({selectedUsers.length})
                    </ContextMenuItem>
                  </>
                ) : null}
                <ContextMenuItem
                  disabled={busyUserId !== null}
                  onSelect={() => {
                    if (row.original.disabled) onEnable([row.original])
                    else onDisable([row.original])
                  }}
                >
                  {row.original.disabled ? 'Enable user' : 'Disable user…'}
                </ContextMenuItem>
                <ContextMenuItem
                  className='text-danger focus:text-danger'
                  disabled={busyUserId !== null}
                  onSelect={() => onDelete(row.original)}
                >
                  <IconTrash className='size-4' />
                  Delete
                </ContextMenuItem>
              </>
            )
          }}
        />
      </DataGridWorkspace>
    </div>
  )
}
