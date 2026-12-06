'use client'

import { useEffect, useState } from 'react'
import { IconTrash } from '@tabler/icons-react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { Section } from '@/components/ui/section'
import { toast } from '@/hooks/use-toast'
import { deleteUserGroupAction } from '@/server/users/actions/delete-user-group-action'
import { successfulBulkIds, summarizeBulkResults } from '@/shared/actions/bulk-action-results'
import { retainVisibleSelectedIds } from '@/shared/model/visible-selection'
import { isBuiltInGroup } from '@/shared/permissions/effective-access'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useLocalGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { ResourceLink } from '@/shared/ui/resource-link'
import type { UserGroup } from '@/shared/contracts/auth-user'
import type { ColumnDef, SortingState } from '@tanstack/react-table'

export const GroupsSection = ({
  groups,
  loading = false,
  onGroupsDeleted
}: {
  loading?: boolean
  groups: UserGroup[]
  onGroupsDeleted: (groupIds: Set<string>) => void
}) => {
  const [isSaving, setIsSaving] = useState(false)
  const [sorting, setSorting] = useState<SortingState>([{ id: 'name', desc: false }])
  const [searchDraft, setSearchDraft] = useState('')
  const [search, setSearch] = useState('')
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [pendingDeleteGroups, setPendingDeleteGroups] = useState<UserGroup[]>([])
  const { rows: visibleGroups, searchItems } = useLocalGridSearch(groups, search, group => ({
    key: group.id,
    title: group.name,
    detail: group.description ?? '',
    href: `/security/groups/${encodeURIComponent(group.id)}`
  }))
  const sortedGroups = [...visibleGroups].sort((left, right) => {
    const activeSorting = sorting.length > 0 ? sorting : [{ id: 'name', desc: false }]
    for (const item of activeSorting) {
      const multiplier = item.desc ? -1 : 1
      const result = left.name.localeCompare(right.name)
      if (result !== 0) return result * multiplier
    }
    return left.id.localeCompare(right.id)
  })
  const selectedGroups = sortedGroups.filter(group => selectedIds.has(group.id))

  useEffect(() => {
    setSelectedIds(current => retainVisibleSelectedIds(groups, current))
  }, [groups])

  const columns: ColumnDef<UserGroup>[] = [
    {
      id: 'name',
      accessorFn: group => group.name,
      header: 'Group',
      size: 480,
      enableHiding: false,
      meta: { compactSlot: 'title', label: 'Group', skeleton: { kind: 'stacked' } },
      cell: ({ row }) => (
        <ResourceLink href={`/security/groups/${row.original.id}`}>
          <div className='font-medium'>{row.original.name}</div>
          <div className='text-xs text-foreground-muted'>{row.original.description}</div>
        </ResourceLink>
      )
    }
  ]

  const deleteGroups = async (targets: UserGroup[]) => {
    if (targets.length === 0) return
    setIsSaving(true)
    try {
      const results = await Promise.allSettled(targets.map(group => deleteUserGroupAction(group.id)))
      const deletedIds = successfulBulkIds(targets, results)
      onGroupsDeleted(deletedIds)
      setSelectedIds(current => new Set([...current].filter(id => !deletedIds.has(id))))
      setPendingDeleteGroups([])
      toast({
        variant: 'success',
        ...summarizeBulkResults(results, 'Selected groups deleted', 'Some groups could not be deleted')
      })
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <>
      <Section
        surface='plain'
        aria-label='Group list'
      >
        <DataGridWorkspace
          disabled={loading}
          search={searchDraft}
          appliedSearch={search}
          searchPlaceholder='Search groups'
          searchItems={searchItems}
          onSearchChange={setSearchDraft}
          onSearch={setSearch}
          selectedCount={selectedGroups.length}
          bulkActions={
            <Button
              type='button'
              variant='danger-ghost'
              disabled={isSaving}
              onClick={() => setPendingDeleteGroups(selectedGroups)}
            >
              <IconTrash className='size-4' />
              Delete selected
            </Button>
          }
        >
          <DataGrid
            loading={loading}
            columns={columns}
            data={sortedGroups}
            virtualized={{ fillPage: true, label: 'Groups', resetKey: search }}
            getRowId={group => group.id}
            sorting={sorting}
            onSortingChange={updater =>
              setSorting(current => (typeof updater === 'function' ? updater(current) : updater))
            }
            selection={{
              disabled: loading,
              canSelectId: id => !isBuiltInGroup(id),
              selectedIds,
              onSelectedIdsChange: setSelectedIds
            }}
            minWidth='38rem'
            emptyState={
              <DataGridEmptyState
                artwork='accounts'
                artworkSize='page'
                title='No groups yet'
                description='Create a group to manage shared permissions and quotas.'
              />
            }
            rowContextMenu={row => {
              const hasBulkSelection = selectedIds.has(row.original.id) && selectedGroups.length > 1
              return (
                <>
                  {hasBulkSelection ? (
                    <ContextMenuItem
                      className='text-danger focus:text-danger'
                      disabled={isSaving}
                      onSelect={() => setPendingDeleteGroups(selectedGroups)}
                    >
                      <IconTrash className='size-4' />
                      Delete selected ({selectedGroups.length})
                    </ContextMenuItem>
                  ) : null}
                  <ContextMenuItem asChild>
                    <Link href={`/security/groups/${row.original.id}`}>Open group</Link>
                  </ContextMenuItem>
                  {!isBuiltInGroup(row.original.id) ? (
                    <ContextMenuItem
                      className='text-danger focus:text-danger'
                      disabled={isSaving}
                      onSelect={() => setPendingDeleteGroups([row.original])}
                    >
                      <IconTrash className='size-4' />
                      Delete
                    </ContextMenuItem>
                  ) : null}
                </>
              )
            }}
          />
        </DataGridWorkspace>
      </Section>
      <ConfirmMutationDialog
        open={pendingDeleteGroups.length > 0}
        title={
          pendingDeleteGroups.length === 1
            ? `Delete ${pendingDeleteGroups[0]?.name}?`
            : `Delete ${pendingDeleteGroups.length} selected groups?`
        }
        description='Members lose the permissions and quotas they inherit from the deleted groups.'
        confirmLabel={pendingDeleteGroups.length === 1 ? 'Delete group' : 'Delete groups'}
        pending={isSaving}
        pendingLabel='Deleting…'
        confirmDisabled={pendingDeleteGroups.length === 0}
        onConfirm={() => void deleteGroups(pendingDeleteGroups)}
        onOpenChange={open => {
          if (!open) setPendingDeleteGroups([])
        }}
      />
    </>
  )
}
