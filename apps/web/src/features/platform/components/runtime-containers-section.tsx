'use client'

import { useMemo } from 'react'
import { IconEye, IconPlayerStopFilled, IconTerminal2, IconTrash } from '@tabler/icons-react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { RowActionButton } from '@/components/ui/row-actions'
import { Section } from '@/components/ui/section'
import { Visible } from '@/components/ui/visible'
import { parsePlatformInventorySort } from '@/shared/model/platform-inventory-sort'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useResourceGridController } from '@/shared/ui/data-grid/use-resource-grid-controller'
import { useRuntimeContainerActions } from '../hooks/use-runtime-container-actions'
import { RuntimeInventoryEmptyState, PlatformResourceScopeFilter } from './platform-resource-scope-filter'
import {
  buildContainersGridHref,
  canRunBulkContainerAction,
  selectVisibleOrphanedContainerIds
} from './runtime-containers-section-model'
import { containerStateGroup, containerStateGroups, createContainerColumns } from './runtime-containers-table-parts'
import { RuntimeContainerFilters } from './runtime-grid-filter-controls'
import { createInventoryFilters } from './runtime-grid-query-utils'
import type { PlatformContainersGridResult, PlatformContainersGridQuery } from '@/shared/contracts/platform'

export const RuntimeContainersSection = ({
  containersGrid,
  gridQuery
}: {
  containersGrid: PlatformContainersGridResult
  gridQuery: PlatformContainersGridQuery
}) => {
  const {
    search,
    setSearch,
    query,
    isNavigating,
    selectedIds,
    setSelectedIds,
    selectedItems: selectedContainers,
    sorting,
    pushGridParams,
    onSearch,
    onSortingChange,
    deselectItems,
    refresh
  } = useResourceGridController({
    items: containersGrid.items,
    gridQuery,
    parseSort: sort => parsePlatformInventorySort('containers', sort),
    buildHref: buildContainersGridHref
  })
  const {
    pendingAction,
    setPendingAction,
    pendingBulkAction,
    setPendingBulkAction,
    busyId,
    runContainerAction,
    runBulkAction
  } = useRuntimeContainerActions({ selectedContainers, deselectItems, refresh })

  const selectVisibleOrphaned = () => {
    setSelectedIds(selectVisibleOrphanedContainerIds(containersGrid.items, selectedIds))
  }

  const ownership = query.ownership ?? 'managed'
  // Rows are grouped by state, or filtered to one, so a state column would repeat its heading on every row.
  const columns = useMemo(
    () => createContainerColumns({ showManaged: ownership !== 'managed', showState: false }),
    [ownership]
  )
  const { add, activeFilters, resetFilters } = createInventoryFilters<PlatformContainersGridQuery>(pushGridParams)
  add('state', 'State', gridQuery.state || undefined, undefined)
  add(
    'application',
    'Application',
    gridQuery.application
      ? (containersGrid.facets.applicationNames?.[gridQuery.application] ?? gridQuery.application)
      : undefined,
    undefined
  )
  add('image', 'Image', gridQuery.image || undefined, undefined)
  add('network', 'Network', gridQuery.network || undefined, undefined)

  return (
    <>
      <Section
        surface='plain'
        contentClassName='gap-4'
      >
        <Visible when={containersGrid.orphanedCount > 0}>
          <div className='flex flex-wrap items-center justify-between gap-3 rounded-control border border-danger/(--feedback-border-opacity) bg-danger/10 p-3 text-sm'>
            <span className='text-danger'>
              {containersGrid.orphanedCount} managed Rebroid container
              {containersGrid.orphanedCount === 1 ? '' : 's'} no longer have an app record.
            </span>
            <Button
              type='button'
              variant='danger'
              disabled={busyId === 'bulk'}
              onClick={selectVisibleOrphaned}
            >
              Select visible orphaned
            </Button>
          </div>
        </Visible>

        <DataGridWorkspace
          updating={isNavigating}
          actions={
            <PlatformResourceScopeFilter
              value={ownership}
              onValueChange={next => pushGridParams({ ownership: next })}
            />
          }
          search={search}
          appliedSearch={gridQuery.q ?? ''}
          searchPlaceholder='Search containers'
          searchItems={() =>
            containersGrid.items.map(container => ({
              key: container.id,
              title: container.names[0] ?? container.shortId,
              detail: container.image,
              keywords: [container.id, ...container.names].join(' '),
              href: `/runtime/containers/${encodeURIComponent(container.id)}`
            }))
          }
          onSearchChange={setSearch}
          onSearch={onSearch}
          filters={
            <RuntimeContainerFilters
              page={containersGrid}
              query={query}
              onUpdate={pushGridParams}
            />
          }
          filterTitle='Filter containers'
          filterDescription='Narrow the Docker inventory by lifecycle and resource relationships.'
          activeFilters={activeFilters}
          onResetFilters={resetFilters}
          selectedCount={selectedContainers.length}
          bulkActions={
            <>
              <Button
                type='button'
                variant='ghost'
                disabled={busyId === 'bulk' || !canRunBulkContainerAction(selectedContainers)}
                onClick={() => setPendingBulkAction('stop')}
              >
                Stop selected
              </Button>
              <Button
                type='button'
                variant='danger-ghost'
                disabled={busyId === 'bulk' || !canRunBulkContainerAction(selectedContainers)}
                onClick={() => setPendingBulkAction('remove')}
              >
                Remove selected
              </Button>
            </>
          }
        >
          <DataGrid
            columns={columns}
            data={containersGrid.items}
            virtualized={{ fillPage: true, label: 'Docker containers', resetKey: JSON.stringify(gridQuery) }}
            getRowId={container => container.id}
            getRowGroupLabel={gridQuery.state ? undefined : containerStateGroup}
            rowGroupOrder={containerStateGroups}
            rowQuickAction={row =>
              row.original.state === 'running' ? (
                <RowActionButton
                  label='Stop container'
                  disabled={busyId === row.original.id || busyId === 'bulk'}
                  onClick={() => setPendingAction({ type: 'stop', container: row.original })}
                >
                  <IconPlayerStopFilled className='size-4' />
                </RowActionButton>
              ) : null
            }
            sorting={sorting}
            onSortingChange={onSortingChange}
            selection={{
              selectAllLimit: 100,
              selectedIds,
              onSelectedIdsChange: setSelectedIds
            }}
            emptyState={
              <RuntimeInventoryEmptyState
                resource='containers'
                ownership={gridQuery.ownership}
                onShowAll={() => pushGridParams({ ownership: 'all' })}
              />
            }
            rowContextMenu={row => {
              const hasBulkSelection = selectedIds.has(row.original.id) && selectedContainers.length > 1
              return (
                <>
                  {hasBulkSelection ? (
                    <>
                      <ContextMenuItem
                        disabled={busyId === 'bulk'}
                        onSelect={() => setPendingBulkAction('stop')}
                      >
                        <IconPlayerStopFilled className='size-4' />
                        Stop selected ({selectedContainers.length})
                      </ContextMenuItem>
                      <ContextMenuItem
                        className='text-danger focus:text-danger'
                        disabled={busyId === 'bulk'}
                        onSelect={() => setPendingBulkAction('remove')}
                      >
                        <IconTrash className='size-4' />
                        Remove selected ({selectedContainers.length})
                      </ContextMenuItem>
                    </>
                  ) : null}
                  <ContextMenuItem asChild>
                    <Link href={`/runtime/containers/${row.original.id}`}>
                      <IconEye className='size-4' />
                      Details
                    </Link>
                  </ContextMenuItem>
                  {row.original.applicationId && !row.original.orphaned ? (
                    <ContextMenuItem asChild>
                      <Link href={`/devices/${row.original.applicationId}?logs=1`}>
                        <IconTerminal2 className='size-4' />
                        Logs
                      </Link>
                    </ContextMenuItem>
                  ) : null}
                  <ContextMenuItem
                    disabled={row.original.state !== 'running'}
                    onSelect={() => setPendingAction({ type: 'stop', container: row.original })}
                  >
                    <IconPlayerStopFilled className='size-4' />
                    Stop
                  </ContextMenuItem>
                  <ContextMenuItem
                    className='text-danger focus:text-danger'
                    onSelect={() => setPendingAction({ type: 'remove', container: row.original })}
                  >
                    <IconTrash className='size-4' />
                    Remove
                  </ContextMenuItem>
                </>
              )
            }}
          />
        </DataGridWorkspace>
      </Section>

      <ConfirmMutationDialog
        open={Boolean(pendingAction)}
        title={`${pendingAction?.type === 'stop' ? 'Stop' : 'Remove'} “${pendingAction?.container.names[0] ?? pendingAction?.container.shortId}”?`}
        description={
          pendingAction?.type === 'stop'
            ? 'The Docker container stops and remains available to start again.'
            : 'Permanently delete the Docker container and its writable data. Persistent volumes are kept.'
        }
        tone={pendingAction?.type === 'stop' ? 'warning' : 'danger'}
        confirmLabel={pendingAction?.type === 'stop' ? 'Stop container' : 'Remove container'}
        pendingLabel={pendingAction?.type === 'stop' ? 'Stopping…' : 'Removing…'}
        pending={Boolean(pendingAction && busyId === pendingAction.container.id)}
        onOpenChange={open => {
          if (!open) setPendingAction(null)
        }}
        onConfirm={() => void runContainerAction()}
      />
      <ConfirmMutationDialog
        open={Boolean(pendingBulkAction)}
        title={`${pendingBulkAction === 'stop' ? 'Stop' : 'Remove'} ${selectedContainers.length} containers?`}
        description={
          pendingBulkAction === 'stop'
            ? 'Stop every running container in the selection.'
            : 'Permanently delete eligible containers in the selection and their writable data. Persistent volumes are kept.'
        }
        tone={pendingBulkAction === 'stop' ? 'warning' : 'danger'}
        confirmLabel={pendingBulkAction === 'stop' ? 'Stop containers' : 'Remove containers'}
        pendingLabel={pendingBulkAction === 'stop' ? 'Stopping…' : 'Removing…'}
        pending={busyId === 'bulk'}
        onOpenChange={open => {
          if (!open) setPendingBulkAction(null)
        }}
        onConfirm={() => {
          if (pendingBulkAction) void runBulkAction(pendingBulkAction)
        }}
      />
    </>
  )
}
