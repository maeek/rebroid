'use client'

import { useMemo } from 'react'
import { IconEye, IconTrash } from '@tabler/icons-react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { Section } from '@/components/ui/section'
import { removePlatformNetworkAction } from '@/server/orchestrator/platform/network-actions'
import { parsePlatformInventorySort } from '@/shared/model/platform-inventory-sort'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useResourceGridController } from '@/shared/ui/data-grid/use-resource-grid-controller'
import { useRuntimeRemoval } from '../hooks/use-runtime-removal'
import { RuntimeInventoryEmptyState, PlatformResourceScopeFilter } from './platform-resource-scope-filter'
import { RuntimeNetworkFilters } from './runtime-grid-filter-controls'
import { createInventoryFilters } from './runtime-grid-query-utils'
import {
  buildNetworksGridHref,
  canRemoveSelectedNetworks,
  networkHasAttachedContainers
} from './runtime-networks-section-model'
import { createNetworkColumns } from './runtime-networks-table-parts'
import { removeResourceCopy } from './runtime-remove-copy'
import type {
  PlatformNetwork,
  PlatformNetworksGridResult,
  PlatformNetworksGridQuery
} from '@/shared/contracts/platform'

export const RuntimeNetworksSection = ({
  networksGrid,
  gridQuery
}: {
  networksGrid: PlatformNetworksGridResult
  gridQuery: PlatformNetworksGridQuery
}) => {
  const {
    search,
    setSearch,
    query,
    isNavigating,
    selectedIds,
    setSelectedIds,
    selectedItems: selectedNetworks,
    sorting,
    pushGridParams,
    onSearch,
    onSortingChange,
    deselectItems,
    refresh
  } = useResourceGridController({
    items: networksGrid.items,
    gridQuery,
    parseSort: sort => parsePlatformInventorySort('networks', sort),
    buildHref: buildNetworksGridHref
  })
  const { pendingRemove, setPendingRemove, busyId, confirmRemoval } = useRuntimeRemoval<PlatformNetwork>({
    resource: 'network',
    remove: removePlatformNetworkAction,
    deselectItems,
    refresh
  })

  const ownership = query.ownership ?? 'managed'
  const columns = useMemo(() => createNetworkColumns({ showManaged: ownership !== 'managed' }), [ownership])
  const { add, activeFilters, resetFilters } = createInventoryFilters<PlatformNetworksGridQuery>(pushGridParams)
  add('driver', 'Driver', gridQuery.driver || undefined, undefined)
  add('dockerScope', 'Scope', gridQuery.dockerScope || undefined, undefined)
  add('trait', 'Characteristic', gridQuery.trait === 'all' ? undefined : gridQuery.trait, 'all')
  add('attachment', 'Containers', gridQuery.attachment === 'all' ? undefined : gridQuery.attachment, 'all')
  const removeCopy = removeResourceCopy('network', pendingRemove?.map(network => network.name) ?? [])

  return (
    <>
      <Section
        surface='plain'
        contentClassName='gap-4'
      >
        <DataGridWorkspace
          search={{
            value: search,
            applied: gridQuery.q ?? '',
            scope: 'networks',
            placeholder: 'Search networks',
            items: () =>
              networksGrid.items.map(network => ({
                key: network.id,
                title: network.name,
                detail: network.driver,
                keywords: network.id,
                href: `/runtime/networks/${encodeURIComponent(network.id)}`
              })),
            onChange: setSearch,
            onSubmit: onSearch
          }}
          filter={{
            content: (
              <RuntimeNetworkFilters
                page={networksGrid}
                query={query}
                onUpdate={pushGridParams}
              />
            ),
            title: 'Filter networks',
            description: 'Narrow networks by Docker properties and attached resources.',
            active: activeFilters,
            onReset: resetFilters
          }}
          selection={{
            count: selectedNetworks.length,
            actions: (
              <Button
                type='button'
                variant='danger-ghost'
                disabled={busyId === 'bulk' || !canRemoveSelectedNetworks(selectedNetworks)}
                onClick={() => setPendingRemove(selectedNetworks)}
              >
                Remove selected
              </Button>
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
            data={networksGrid.items}
            virtualized={{ fillPage: true, label: 'Docker networks', resetKey: JSON.stringify(gridQuery) }}
            getRowId={network => network.id}
            sorting={sorting}
            onSortingChange={onSortingChange}
            selection={{
              selectAllLimit: 100,
              selectedIds,
              onSelectedIdsChange: setSelectedIds
            }}
            emptyState={
              <RuntimeInventoryEmptyState
                resource='networks'
                ownership={gridQuery.ownership}
                onShowAll={() => pushGridParams({ ownership: 'all' })}
              />
            }
            rowContextMenu={row => {
              const hasBulkSelection = selectedIds.has(row.original.id) && selectedNetworks.length > 1
              return (
                <>
                  {hasBulkSelection ? (
                    <ContextMenuItem
                      className='text-danger focus:text-danger'
                      disabled={busyId === 'bulk' || !canRemoveSelectedNetworks(selectedNetworks)}
                      onSelect={() => setPendingRemove(selectedNetworks)}
                    >
                      <IconTrash className='size-4' />
                      Remove selected ({selectedNetworks.length})
                    </ContextMenuItem>
                  ) : null}
                  <ContextMenuItem asChild>
                    <Link href={`/runtime/networks/${row.original.id}`}>
                      <IconEye className='size-4' />
                      Details
                    </Link>
                  </ContextMenuItem>
                  <ContextMenuItem
                    className='text-danger focus:text-danger'
                    disabled={networkHasAttachedContainers(row.original)}
                    onSelect={() => setPendingRemove([row.original])}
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
        open={Boolean(pendingRemove)}
        title={removeCopy.title}
        description='Permanently remove these network settings from Docker. Docker requires you to detach any containers first.'
        confirmLabel={removeCopy.confirmLabel}
        pendingLabel='Removing…'
        pending={busyId !== null}
        onOpenChange={open => {
          if (!open) setPendingRemove(null)
        }}
        onConfirm={() => void confirmRemoval()}
      />
    </>
  )
}
