'use client'

import { useState } from 'react'
import { IconPencil, IconTrash } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { Section } from '@/components/ui/section'
import { useAction } from '@/hooks/use-action'
import { useFailureText } from '@/hooks/use-failure-text'
import { deleteUserGroupsAction } from '@/server/users/actions/bulk-account-actions'
import { pagePath } from '@/shared/navigation/path'
import { isBuiltInGroup } from '@/shared/permissions/effective-access'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { runBulkAction } from '@/shared/ui/data-grid/run-bulk-action'
import { useLocalGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { useRowSelection } from '@/shared/ui/data-grid/use-row-selection'
import { ResourceLink } from '@/shared/ui/resource-link'
import type { UserGroup } from '@/shared/contracts/auth-user'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'
import type { SortingState } from '@tanstack/react-table'

export const GroupsSection = ({
  groups,
  loading = false,
  onGroupsDeleted
}: {
  loading?: boolean
  groups: UserGroup[]
  onGroupsDeleted: (groupIds: Set<string>) => void
}) => {
  const t = useTranslations('settingsUsers.groupList')
  const failureText = useFailureText()
  const { run, pending: isSaving } = useAction()
  const [sorting, setSorting] = useState<SortingState>([{ id: 'name', desc: false }])
  const [searchDraft, setSearchDraft] = useState('')
  const [search, setSearch] = useState('')
  const { selectedIds, setSelectedIds, deselect } = useRowSelection(groups)
  const [pendingDeleteGroups, setPendingDeleteGroups] = useState<UserGroup[]>([])
  const { rows: visibleGroups, searchItems } = useLocalGridSearch(groups, search, group => ({
    key: group.id,
    title: group.name,
    detail: group.description ?? '',
    href: pagePath('/admin/security/groups/[id]', { id: group.id })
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

  const columns: DataGridColumnDef<UserGroup>[] = [
    {
      id: 'name',
      accessorFn: group => group.name,
      header: t('group'),
      size: 480,
      enableHiding: false,
      meta: { compactSlot: 'title', label: t('group'), skeleton: { kind: 'stacked' } },
      cell: ({ row }) => (
        <div className='grid min-w-0 gap-0.5'>
          <ResourceLink
            href={pagePath('/admin/security/groups/[id]', { id: row.original.id })}
            className='justify-self-start truncate font-medium'
          >
            {row.original.name}
          </ResourceLink>
          {row.original.description ? (
            <span className='truncate text-xs text-foreground-muted'>{row.original.description}</span>
          ) : null}
        </div>
      )
    }
  ]

  const deleteGroups = async (targets: UserGroup[]) => {
    if (targets.length === 0) return
    await run(async () => {
      const { succeededIds: deletedIds } = await runBulkAction(
        failureText,
        targets,
        items => deleteUserGroupsAction(items.map(group => group.id)),
        {
          successTitle: t('deleted'),
          failureTitle: t('deleteFailed')
        }
      )
      onGroupsDeleted(deletedIds)
      deselect(deletedIds)
      setPendingDeleteGroups([])
    })
  }

  return (
    <>
      <Section
        surface='plain'
        aria-label={t('label')}
      >
        <DataGridWorkspace
          search={{
            value: searchDraft,
            applied: search,
            scope: 'groups',
            placeholder: t('search'),
            items: searchItems,
            onChange: setSearchDraft,
            onSubmit: setSearch
          }}
          selection={{
            count: selectedGroups.length,
            actions: (
              <Button
                type='button'
                variant='danger-ghost'
                disabled={isSaving}
                onClick={() => setPendingDeleteGroups(selectedGroups)}
              >
                <IconTrash className='size-4' />
                {t('deleteSelected')}
              </Button>
            )
          }}
          disabled={loading}
        >
          <DataGrid
            loading={loading}
            columns={columns}
            data={sortedGroups}
            virtualized={{ fillPage: true, label: t('gridLabel'), resetKey: search }}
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
                title={t('emptyTitle')}
                description={t('emptyDescription')}
              />
            }
            rowContextMenu={row => {
              const hasBulkSelection = selectedIds.has(row.original.id) && selectedGroups.length > 1
              return (
                <>
                  {hasBulkSelection ? (
                    <>
                      <ContextMenuItem
                        variant='danger'
                        disabled={isSaving}
                        onSelect={() => setPendingDeleteGroups(selectedGroups)}
                      >
                        <IconTrash className='size-4' />
                        {t('deleteSelectedCount', { count: selectedGroups.length })}
                      </ContextMenuItem>
                      <ContextMenuSeparator />
                    </>
                  ) : null}
                  <ContextMenuItem asChild>
                    <Link href={pagePath('/admin/security/groups/[id]', { id: row.original.id })}>
                      <IconPencil className='size-4' />
                      {t('open')}
                    </Link>
                  </ContextMenuItem>
                  {!isBuiltInGroup(row.original.id) ? (
                    <>
                      <ContextMenuSeparator />
                      <ContextMenuItem
                        variant='danger'
                        disabled={isSaving}
                        onSelect={() => setPendingDeleteGroups([row.original])}
                      >
                        <IconTrash className='size-4' />
                        {t('delete')}
                      </ContextMenuItem>
                    </>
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
            ? t('confirm.titleOne', { name: pendingDeleteGroups[0]?.name ?? '' })
            : t('confirm.titleMany', { count: pendingDeleteGroups.length })
        }
        description={t('confirm.description')}
        confirmLabel={t('confirm.action', { count: pendingDeleteGroups.length })}
        pending={isSaving}
        pendingLabel={t('confirm.pending')}
        confirmDisabled={pendingDeleteGroups.length === 0}
        onConfirm={() => void deleteGroups(pendingDeleteGroups)}
        onOpenChange={open => {
          if (!open) setPendingDeleteGroups([])
        }}
      />
    </>
  )
}
