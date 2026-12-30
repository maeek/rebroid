'use client'

import { useState } from 'react'
import { IconPencil, IconTrash } from '@tabler/icons-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useFormatter, useTranslations } from 'next-intl'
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
import { useGridDetails } from '@/shared/ui/data-grid/use-grid-details'
import { useAddressGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { useRowSelection } from '@/shared/ui/data-grid/use-row-selection'
import { ResourceLink } from '@/shared/ui/resource-link'
import { ResourceNameCell } from '@/shared/ui/resource-tile/resource-tile'
import { GroupAccessCell } from './group-access-cell'
import type { UserGroup } from '@/shared/contracts/auth-user'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'

export const GroupsSection = ({
  groups,
  memberCounts,
  loading = false,
  onGroupsDeleted
}: {
  loading?: boolean
  groups: UserGroup[]
  memberCounts: Readonly<Record<string, number>>
  onGroupsDeleted: (groupIds: ReadonlySet<string>) => void
}) => {
  const t = useTranslations('settingsUsers.groupList')
  const format = useFormatter()
  const details = useGridDetails()
  const router = useRouter()
  const failureText = useFailureText()
  const { run, pending: isSaving } = useAction()
  const { selectedIds, setSelectedIds, deselect } = useRowSelection(groups)
  const [pendingDeleteGroups, setPendingDeleteGroups] = useState<UserGroup[]>([])
  const { rows: visibleGroups, search } = useAddressGridSearch(groups, group => ({
    key: group.id,
    title: group.name,
    detail: group.description ?? '',
    href: pagePath('/admin/security/groups/[id]', { id: group.id })
  }))
  const selectedGroups = visibleGroups.filter(group => selectedIds.has(group.id))

  const columns: DataGridColumnDef<UserGroup>[] = [
    {
      id: 'name',
      accessorFn: group => group.name,
      header: t('group'),
      size: 480,
      enableHiding: false,
      meta: { compactSlot: 'title', skeleton: { kind: 'stacked', tile: true } },
      cell: ({ row }) => (
        <ResourceNameCell type='group'>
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
        </ResourceNameCell>
      )
    },
    {
      id: 'access',
      header: t('access'),
      size: 380,
      enableSorting: false,
      meta: { grow: false, compactSlot: 'details', skeleton: { kind: 'text' } },
      cell: ({ row }) => <GroupAccessCell group={row.original} />
    },
    {
      id: 'members',
      accessorFn: group => memberCounts[group.id] ?? 0,
      header: t('members'),
      size: 110,
      meta: { grow: false, compactSlot: 'details', skeleton: { kind: 'text' } },
      cell: ({ row }) => <span className='tabular-nums'>{format.number(memberCounts[row.original.id] ?? 0)}</span>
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
          failureTitle: t('deleteFailed'),
          deselect,
          refresh: router.refresh
        }
      )
      onGroupsDeleted(deletedIds)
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
            ...search,
            scope: 'groups',
            placeholder: t('search')
          }}
          selection={{
            count: selectedGroups.length,
            bulkActions: [
              {
                id: 'delete',
                icon: IconTrash,
                label: t('deleteSelected'),
                menuLabel: t('deleteSelectedCount', { count: selectedGroups.length }),
                tone: 'danger',
                disabled: isSaving,
                onSelect: () => setPendingDeleteGroups(selectedGroups)
              }
            ]
          }}
          disabled={loading}
        >
          <DataGrid
            loading={loading}
            columns={columns}
            data={visibleGroups}
            virtualized={{ fillPage: true, label: t('gridLabel'), resetKey: search.applied }}
            getRowId={group => group.id}
            rowDetails={{
              state: details,
              getLabel: group => group.name,
              getHref: group => pagePath('/admin/security/groups/[id]', { id: group.id })
            }}
            sorting={[{ id: 'name', desc: false }]}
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
            rowContextMenu={row => (
              <>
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
            )}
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
