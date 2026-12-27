'use client'

import { useMemo } from 'react'
import { IconEye, IconTrash } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { Section } from '@/components/ui/section'
import { removePlatformNetworksAction } from '@/server/orchestrator/platform/network-actions'
import { networkHref } from '@/shared/model/container-resource-href'
import { dockerRowId, withHostName } from '@/shared/model/platform/docker-host'
import { parsePlatformInventorySort } from '@/shared/model/platform-inventory-sort'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useResourceGridController } from '@/shared/ui/data-grid/use-resource-grid-controller'
import { useRuntimeRemoval } from '../hooks/use-runtime-removal'
import { RuntimeInventoryEmptyState, PlatformResourceScopeFilter } from './platform-resource-scope-filter'
import { RuntimeNetworkFilters } from './runtime-grid-filter-controls'
import { createInventoryFilters, hostFilterLabel } from './runtime-grid-query-utils'
import {
  buildNetworksGridHref,
  canRemoveSelectedNetworks,
  networkHasAttachedContainers
} from './runtime-networks-section-model'
import { createNetworkColumns } from './runtime-networks-table-parts'
import { useRemoveResourceCopy } from './runtime-remove-copy'
import { UnavailableHostsNotice } from './unavailable-hosts-notice'
import type {
  OnDockerHost,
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
  const t = useTranslations('platform')
  const tCommon = useTranslations('common.actions')
  const tDetails = useTranslations('platformDetails')
  const removeResourceCopy = useRemoveResourceCopy()
  const rows = useMemo(() => networksGrid.items.map(network => ({ id: dockerRowId(network) })), [networksGrid.items])
  const {
    search,
    setSearch,
    query,
    isNavigating,
    selectedIds,
    setSelectedIds,
    sorting,
    pushGridParams,
    onSearch,
    onSortingChange,
    deselectItems,
    refresh
  } = useResourceGridController({
    items: rows,
    gridQuery,
    parseSort: sort => parsePlatformInventorySort('networks', sort),
    buildHref: buildNetworksGridHref
  })
  const selectedNetworks = networksGrid.items.filter(network => selectedIds.has(dockerRowId(network)))
  const { pendingRemove, setPendingRemove, busyId, confirmRemoval } = useRuntimeRemoval<OnDockerHost<PlatformNetwork>>({
    resource: 'network',
    remove: removePlatformNetworksAction,
    deselectItems,
    refresh
  })

  const ownership = query.ownership ?? 'managed'
  const showHost = networksGrid.hosts.length > 1
  const columns = useMemo(
    () => createNetworkColumns(t, { showManaged: ownership !== 'managed', showHost }),
    [t, ownership, showHost]
  )
  const { add, activeFilters, resetFilters } = createInventoryFilters<PlatformNetworksGridQuery>(pushGridParams)
  add('host', t('filters.host'), hostFilterLabel(networksGrid, gridQuery.host), undefined)
  const traitLabels = {
    internal: t('filters.networks.internal'),
    attachable: t('filters.networks.attachable'),
    ingress: t('filters.networks.ingress')
  }
  const attachmentLabels = { attached: t('filters.networks.attached'), unattached: t('filters.networks.unattached') }
  add('driver', t('filters.networks.driver'), gridQuery.driver || undefined, undefined)
  add('dockerScope', t('filters.networks.scopeChip'), gridQuery.dockerScope || undefined, undefined)
  add(
    'trait',
    t('filters.networks.characteristic'),
    gridQuery.trait && gridQuery.trait !== 'all' ? traitLabels[gridQuery.trait] : undefined,
    'all'
  )
  add(
    'attachment',
    t('filters.networks.containers'),
    gridQuery.attachment && gridQuery.attachment !== 'all' ? attachmentLabels[gridQuery.attachment] : undefined,
    'all'
  )
  const removeCopy = removeResourceCopy(
    'network',
    pendingRemove?.map(network => withHostName(networksGrid, network, network.name)) ?? []
  )

  return (
    <>
      <Section
        surface='plain'
        contentClassName='gap-4'
      >
        <UnavailableHostsNotice
          resource='networks'
          hosts={networksGrid.unavailableHosts}
        />
        <DataGridWorkspace
          search={{
            value: search,
            applied: gridQuery.q ?? '',
            scope: 'networks',
            placeholder: t('inventory.search.networks'),
            items: () =>
              networksGrid.items.map(network => ({
                key: dockerRowId(network),
                title: network.name,
                detail: withHostName(networksGrid, network, network.driver),
                keywords: network.id,
                href: networkHref(network)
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
            title: t('filters.networks.title'),
            description: t('filters.networks.description'),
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
                {t('inventory.removeSelected')}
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
            virtualized={{
              fillPage: true,
              label: t('inventory.gridLabel.networks'),
              resetKey: JSON.stringify(gridQuery)
            }}
            getRowId={dockerRowId}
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
                grid={networksGrid}
                host={gridQuery.host}
                onShowAll={() => pushGridParams({ ownership: 'all' })}
                onShowAllHosts={() => pushGridParams({ host: undefined })}
              />
            }
            rowContextMenu={row => {
              const hasBulkSelection = selectedIds.has(dockerRowId(row.original)) && selectedNetworks.length > 1
              return (
                <>
                  {hasBulkSelection ? (
                    <>
                      <ContextMenuItem
                        variant='danger'
                        disabled={busyId === 'bulk' || !canRemoveSelectedNetworks(selectedNetworks)}
                        onSelect={() => setPendingRemove(selectedNetworks)}
                      >
                        <IconTrash className='size-4' />
                        {t('inventory.removeSelectedCount', { count: selectedNetworks.length })}
                      </ContextMenuItem>
                      <ContextMenuSeparator />
                    </>
                  ) : null}
                  <ContextMenuItem asChild>
                    <Link href={networkHref(row.original)}>
                      <IconEye className='size-4' />
                      {t('inventory.details')}
                    </Link>
                  </ContextMenuItem>
                  <ContextMenuSeparator />
                  <ContextMenuItem
                    variant='danger'
                    disabledReason={
                      networkHasAttachedContainers(row.original)
                        ? tDetails('network.removeBlocked', { count: row.original.containers.length })
                        : null
                    }
                    onSelect={() => setPendingRemove([row.original])}
                  >
                    <IconTrash className='size-4' />
                    {tCommon('remove')}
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
        description={t('networks.removeDescription')}
        confirmLabel={removeCopy.confirmLabel}
        pendingLabel={t('inventory.removing')}
        pending={busyId !== null}
        onOpenChange={open => {
          if (!open) setPendingRemove(null)
        }}
        onConfirm={() => void confirmRemoval()}
      />
    </>
  )
}
