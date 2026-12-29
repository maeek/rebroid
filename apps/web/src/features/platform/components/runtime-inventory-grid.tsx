'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Section } from '@/components/ui/section'
import { withHostName } from '@/shared/model/platform/docker-host'
import { DataGrid, type DataGridProps } from '@/shared/ui/data-grid/data-grid'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useGridDetails } from '@/shared/ui/data-grid/use-grid-details'
import { PlatformResourceScopeFilter, RuntimeInventoryEmptyState } from './platform-resource-scope-filter'
import { UnavailableHostsNotice } from './unavailable-hosts-notice'
import type { RuntimeInventory } from '../hooks/use-runtime-inventory'
import type { DataGridBulkAction } from '@/shared/ui/data-grid/data-grid-bulk-actions'
import type { LocalSearchItem } from '@/shared/ui/workspace-search/search-context'
import type { Route } from 'next'

/** What every list of Docker resources shares. A kind brings its columns, filters, actions and notices. */
export const RuntimeInventoryGrid = <TItem extends { hostId: string; hostName: string }>({
  inventory,
  columns,
  filters,
  describe,
  details,
  bulkActions,
  selectAllLimit = 100,
  actions,
  rowQuickAction,
  rowContextMenu,
  getRowGroupLabel,
  children
}: {
  inventory: RuntimeInventory<TItem>
  filters: ReactNode
  /** The item in the workspace search. The host's name is added to its detail. */
  describe: (item: TItem) => Omit<LocalSearchItem, 'key' | 'href'> & { href: Route }
  /** What the panel beside the list says about an item, below what the columns do. */
  details?: (item: TItem) => ReactNode
  bulkActions: readonly DataGridBulkAction[]
  selectAllLimit?: number
  /** Controls in front of the choice between Rebroid's resources and all of them. */
  actions?: ReactNode
  /** Notices above the list. */
  children?: ReactNode
} & Pick<DataGridProps<TItem>, 'columns' | 'rowQuickAction' | 'rowContextMenu' | 'getRowGroupLabel'>) => {
  const t = useTranslations('platform')
  const { resource, grid, gridQuery, rowId } = inventory
  const detailsState = useGridDetails()
  return (
    <Section
      surface='plain'
      contentClassName='gap-4'
    >
      <UnavailableHostsNotice
        resource={resource}
        hosts={grid.unavailableHosts}
      />
      {children}
      <DataGridWorkspace
        cards={resource}
        search={{
          value: inventory.search,
          applied: gridQuery.q ?? '',
          scope: resource,
          placeholder: t(`inventory.search.${resource}`),
          items: () =>
            grid.items.map(item => {
              const described = describe(item)
              return { ...described, key: rowId(item), detail: withHostName(grid, item, described.detail) }
            }),
          onChange: inventory.setSearch,
          onSubmit: inventory.onSearch
        }}
        filter={{
          content: filters,
          title: t(`filters.${resource}.title`),
          description: t(`filters.${resource}.description`),
          active: inventory.activeFilters,
          onReset: inventory.resetFilters
        }}
        selection={{ count: inventory.selected.length, bulkActions }}
        updating={inventory.isNavigating || inventory.outdated}
        actions={
          <>
            {actions}
            <PlatformResourceScopeFilter
              value={inventory.ownership}
              onValueChange={inventory.showOwnership}
            />
          </>
        }
      >
        <DataGrid
          columns={columns}
          data={grid.items}
          virtualized={{
            fillPage: true,
            label: t(`inventory.gridLabel.${resource}`),
            resetKey: JSON.stringify(gridQuery)
          }}
          getRowId={rowId}
          getRowGroupLabel={getRowGroupLabel}
          sorting={inventory.sorting}
          onSortingChange={inventory.onSortingChange}
          selection={{
            selectAllLimit,
            selectedIds: inventory.selectedIds,
            onSelectedIdsChange: inventory.setSelectedIds
          }}
          emptyState={
            <RuntimeInventoryEmptyState
              resource={resource}
              ownership={gridQuery.ownership}
              grid={grid}
              host={gridQuery.host}
              onShowAll={() => inventory.showOwnership('all')}
              onShowAllHosts={inventory.showEveryHost}
            />
          }
          rowDetails={{
            state: detailsState,
            getLabel: item => describe(item).title,
            getHref: item => describe(item).href,
            render: details
          }}
          rowQuickAction={rowQuickAction}
          rowContextMenu={rowContextMenu}
          loading={inventory.loading}
          outdated={inventory.outdated}
        />
      </DataGridWorkspace>
    </Section>
  )
}
