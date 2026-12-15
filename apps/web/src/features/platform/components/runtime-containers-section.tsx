'use client'

import { useMemo } from 'react'
import {
  IconDeviceMobile,
  IconEye,
  IconPlayerPlayFilled,
  IconPlayerStopFilled,
  IconTerminal2,
  IconTrash
} from '@tabler/icons-react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { Notice } from '@/components/ui/notice'
import { RowActionButton } from '@/components/ui/row-actions'
import { Section } from '@/components/ui/section'
import { Visible } from '@/components/ui/visible'
import { isContainerRunning } from '@/shared/model/platform/container-state'
import { parsePlatformInventorySort } from '@/shared/model/platform-inventory-sort'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useResourceGridController } from '@/shared/ui/data-grid/use-resource-grid-controller'
import { useRuntimeContainerActions } from '../hooks/use-runtime-container-actions'
import { RuntimeInventoryEmptyState, PlatformResourceScopeFilter } from './platform-resource-scope-filter'
import {
  buildContainersGridHref,
  canStartPlatformContainer,
  selectVisibleOrphanedContainerIds
} from './runtime-containers-section-model'
import { createContainerColumns } from './runtime-containers-table-parts'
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
    startContainer,
    bulkTargets,
    runBulkContainerAction
  } = useRuntimeContainerActions({ selectedContainers, deselectItems, refresh })
  const pendingBulkCount = pendingBulkAction ? bulkTargets[pendingBulkAction].length : 0

  const selectVisibleOrphaned = () => {
    setSelectedIds(selectVisibleOrphanedContainerIds(containersGrid.items, selectedIds))
  }

  const ownership = query.ownership ?? 'managed'
  // A column that repeats the active filter on every row says nothing: hide it while that filter is set.
  const stateFiltered = Boolean(gridQuery.state)
  const columns = useMemo(
    () => createContainerColumns({ showManaged: ownership !== 'managed', showState: !stateFiltered }),
    [ownership, stateFiltered]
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
          <Notice
            tone='danger'
            title={`${containersGrid.orphanedCount} managed Rebroid container${containersGrid.orphanedCount === 1 ? '' : 's'} no longer have an app record.`}
            actions={
              <Button
                type='button'
                variant='danger'
                disabled={busyId === 'bulk'}
                onClick={selectVisibleOrphaned}
              >
                Select visible orphaned
              </Button>
            }
          />
        </Visible>

        <DataGridWorkspace
          search={{
            value: search,
            applied: gridQuery.q ?? '',
            scope: 'containers',
            placeholder: 'Search containers',
            items: () =>
              containersGrid.items.map(container => ({
                key: container.id,
                title: container.names[0] ?? container.shortId,
                detail: container.image,
                keywords: [container.id, ...container.names].join(' '),
                href: `/runtime/containers/${encodeURIComponent(container.id)}`
              })),
            onChange: setSearch,
            onSubmit: onSearch
          }}
          filter={{
            content: (
              <RuntimeContainerFilters
                page={containersGrid}
                query={query}
                onUpdate={pushGridParams}
              />
            ),
            title: 'Filter containers',
            description: 'Narrow the Docker inventory by lifecycle and resource relationships.',
            active: activeFilters,
            onReset: resetFilters
          }}
          selection={{
            count: selectedContainers.length,
            actions: (
              <>
                <Button
                  type='button'
                  variant='ghost'
                  disabled={busyId === 'bulk' || bulkTargets.start.length === 0}
                  onClick={() => void runBulkContainerAction('start')}
                >
                  Start selected
                </Button>
                <Button
                  type='button'
                  variant='ghost'
                  disabled={busyId === 'bulk' || bulkTargets.stop.length === 0}
                  onClick={() => setPendingBulkAction('stop')}
                >
                  Stop selected
                </Button>
                <Button
                  type='button'
                  variant='danger-ghost'
                  disabled={busyId === 'bulk' || bulkTargets.remove.length === 0}
                  onClick={() => setPendingBulkAction('remove')}
                >
                  Remove selected
                </Button>
              </>
            )
          }}
          updating={isNavigating}
          actions={
            <PlatformResourceScopeFilter
              value={ownership}
              onValueChange={next => pushGridParams({ ownership: next })}
            />
          }
        >
          <DataGrid
            columns={columns}
            data={containersGrid.items}
            virtualized={{ fillPage: true, label: 'Docker containers', resetKey: JSON.stringify(gridQuery) }}
            getRowId={container => container.id}
            rowQuickAction={row => {
              const rowBusy = busyId === row.original.id || busyId === 'bulk'
              if (isContainerRunning(row.original)) {
                return (
                  <RowActionButton
                    label='Stop container'
                    disabled={rowBusy}
                    onClick={() => setPendingAction({ type: 'stop', container: row.original })}
                  >
                    <IconPlayerStopFilled className='size-4' />
                  </RowActionButton>
                )
              }
              if (canStartPlatformContainer(row.original)) {
                return (
                  <RowActionButton
                    label='Start container'
                    disabled={rowBusy}
                    onClick={() => void startContainer(row.original)}
                  >
                    <IconPlayerPlayFilled className='size-4' />
                  </RowActionButton>
                )
              }
              return null
            }}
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
                        disabled={busyId === 'bulk' || bulkTargets.start.length === 0}
                        onSelect={() => void runBulkContainerAction('start')}
                      >
                        <IconPlayerPlayFilled className='size-4' />
                        Start selected ({bulkTargets.start.length})
                      </ContextMenuItem>
                      <ContextMenuItem
                        disabled={busyId === 'bulk' || bulkTargets.stop.length === 0}
                        onSelect={() => setPendingBulkAction('stop')}
                      >
                        <IconPlayerStopFilled className='size-4' />
                        Stop selected ({bulkTargets.stop.length})
                      </ContextMenuItem>
                      <ContextMenuItem
                        className='text-danger focus:text-danger'
                        disabled={busyId === 'bulk' || bulkTargets.remove.length === 0}
                        onSelect={() => setPendingBulkAction('remove')}
                      >
                        <IconTrash className='size-4' />
                        Remove selected ({bulkTargets.remove.length})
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
                  {!isContainerRunning(row.original) && row.original.applicationId && !row.original.orphaned ? (
                    <ContextMenuItem asChild>
                      <Link href={`/devices/${encodeURIComponent(row.original.applicationId)}`}>
                        <IconDeviceMobile className='size-4' />
                        Start from device
                      </Link>
                    </ContextMenuItem>
                  ) : (
                    <ContextMenuItem
                      disabled={!canStartPlatformContainer(row.original) || busyId !== null}
                      onSelect={() => void startContainer(row.original)}
                    >
                      <IconPlayerPlayFilled className='size-4' />
                      Start
                    </ContextMenuItem>
                  )}
                  <ContextMenuItem
                    disabled={!isContainerRunning(row.original)}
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
        title={`${pendingBulkAction === 'stop' ? 'Stop' : 'Remove'} ${pendingBulkCount} containers?`}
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
          if (pendingBulkAction) void runBulkContainerAction(pendingBulkAction)
        }}
      />
    </>
  )
}
