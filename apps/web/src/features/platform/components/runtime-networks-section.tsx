'use client'

import { useMemo } from 'react'
import { IconEye, IconTrash } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { removePlatformNetworksAction } from '@/server/orchestrator/platform/network-actions'
import { networkHref } from '@/shared/model/container-resource-href'
import { dockerRowId } from '@/shared/model/platform/docker-host'
import { useRuntimeInventory } from '../hooks/use-runtime-inventory'
import { useRuntimeRemoval } from '../hooks/use-runtime-removal'
import { RuntimeNetworkFilters } from './runtime-grid-filter-controls'
import { RuntimeInventoryGrid } from './runtime-inventory-grid'
import {
  buildNetworksGridHref,
  canRemoveSelectedNetworks,
  networkHasAttachedContainers
} from './runtime-networks-section-model'
import { createNetworkColumns } from './runtime-networks-table-parts'
import { RuntimeRemovalDialog } from './runtime-removal-dialog'
import { RuntimeNetworkDetails } from './runtime-resource-details'
import type { InventoryList } from '../hooks/use-inventory-page'
import type {
  OnDockerHost,
  PlatformNetwork,
  PlatformNetworksGridResult,
  PlatformNetworksGridQuery
} from '@/shared/contracts/platform'

export const RuntimeNetworksSection = (list: InventoryList<PlatformNetworksGridResult, PlatformNetworksGridQuery>) => {
  const { grid, gridQuery } = list
  const t = useTranslations('platform')
  const tCommon = useTranslations('common.actions')
  const tDetails = useTranslations('platformDetails')
  const traitLabels = {
    internal: t('filters.networks.internal'),
    attachable: t('filters.networks.attachable'),
    ingress: t('filters.networks.ingress')
  }
  const attachmentLabels = { attached: t('filters.networks.attached'), unattached: t('filters.networks.unattached') }
  const inventory = useRuntimeInventory({
    ...list,
    resource: 'networks',
    filters: [
      { id: 'driver', label: t('filters.networks.driver'), value: gridQuery.driver || undefined },
      { id: 'dockerScope', label: t('filters.networks.scopeChip'), value: gridQuery.dockerScope || undefined },
      {
        id: 'trait',
        label: t('filters.networks.characteristic'),
        value: gridQuery.trait && gridQuery.trait !== 'all' ? traitLabels[gridQuery.trait] : undefined,
        reset: 'all'
      },
      {
        id: 'attachment',
        label: t('filters.networks.containers'),
        value:
          gridQuery.attachment && gridQuery.attachment !== 'all' ? attachmentLabels[gridQuery.attachment] : undefined,
        reset: 'all'
      }
    ],
    buildHref: buildNetworksGridHref,
    rowId: dockerRowId
  })
  const { selected: selectedNetworks, ownership, showHost } = inventory
  const removal = useRuntimeRemoval<OnDockerHost<PlatformNetwork>>({
    resource: 'network',
    remove: removePlatformNetworksAction,
    deselectItems: inventory.deselectItems,
    refresh: inventory.refresh
  })
  const { setPendingRemove, busyId } = removal

  const columns = useMemo(
    () => createNetworkColumns(t, { showManaged: ownership !== 'managed', showHost }),
    [t, ownership, showHost]
  )

  return (
    <>
      <RuntimeInventoryGrid
        inventory={inventory}
        columns={columns}
        filters={
          <RuntimeNetworkFilters
            page={grid}
            query={inventory.query}
            onUpdate={inventory.pushGridParams}
          />
        }
        describe={network => ({
          title: network.name,
          detail: network.driver,
          keywords: network.id,
          href: networkHref(network)
        })}
        details={network => <RuntimeNetworkDetails network={network} />}
        bulkActions={[
          {
            id: 'remove',
            icon: IconTrash,
            label: t('inventory.removeSelected'),
            menuLabel: t('inventory.removeSelectedCount', { count: selectedNetworks.length }),
            tone: 'danger',
            disabled: busyId === 'bulk' || !canRemoveSelectedNetworks(selectedNetworks),
            onSelect: () => setPendingRemove(selectedNetworks)
          }
        ]}
        rowContextMenu={row => (
          <>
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
        )}
      />
      <RuntimeRemovalDialog
        resource='network'
        removal={removal}
        grid={grid}
        nameOf={network => network.name}
        description={t('networks.removeDescription')}
      />
    </>
  )
}
