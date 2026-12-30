'use client'

import { useMemo } from 'react'
import { IconDownload, IconEye, IconTrash } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { removePlatformImagesAction } from '@/server/orchestrator/platform/image-actions'
import { dockerRowId } from '@/shared/model/platform/docker-host'
import { imageDisplayName } from '@/shared/model/runtime-image/image-display-name'
import { useRuntimeInventory } from '../hooks/use-runtime-inventory'
import { useRuntimeRemoval } from '../hooks/use-runtime-removal'
import { ImagePullsContext } from './image-update-status'
import { RuntimeImageFilters } from './runtime-grid-filter-controls'
import { RuntimeImagePullList } from './runtime-image-pull-list'
import { buildImagesGridHref, imageHref } from './runtime-images-section-model'
import { createImageColumns } from './runtime-images-table-parts'
import { RuntimeInventoryGrid } from './runtime-inventory-grid'
import { RuntimeRemovalDialog } from './runtime-removal-dialog'
import { RuntimeImageDetails } from './runtime-resource-details'
import { imagePullKey, type RuntimeImagePulls } from './use-runtime-image-pull'
import type { InventoryList } from '../hooks/use-inventory-page'
import type {
  OnDockerHost,
  PlatformImagesGridQuery,
  PlatformImagesGridResult,
  PlatformInventoryImage
} from '@/shared/contracts/platform'

export const RuntimeImagesSection = ({
  pulls,
  ...list
}: InventoryList<PlatformImagesGridResult, PlatformImagesGridQuery> & {
  /** The page follows the pulls, because its header starts some of them. */
  pulls: RuntimeImagePulls
}) => {
  const { grid, gridQuery } = list
  const t = useTranslations('platform')
  const tCommon = useTranslations('common.actions')
  const tDetails = useTranslations('platformDetails')
  const usageLabels = {
    'in-use': t('filters.images.inUse'),
    unused: t('filters.images.unused'),
    unknown: t('filters.images.unknownUsage')
  }
  const statusLabels = {
    available: t('images.updates.available'),
    current: t('images.updates.current'),
    failed: t('images.updates.failed'),
    local: t('images.updates.local'),
    unchecked: t('images.updates.notChecked')
  }
  const runtimeLabels = { redroid: 'Redroid', generic: t('filters.images.generic') }
  const gmsLabels = { none: t('filters.images.noGoogleServices'), microg: 'microG', gapps: 'Google Play' }
  const inventory = useRuntimeInventory({
    ...list,
    resource: 'images',
    filters: [
      {
        id: 'usage',
        label: t('filters.images.usage'),
        value: gridQuery.usage && gridQuery.usage !== 'all' ? usageLabels[gridQuery.usage] : undefined,
        reset: 'all'
      },
      {
        id: 'status',
        label: t('filters.images.status'),
        value: gridQuery.status ? statusLabels[gridQuery.status] : undefined
      },
      {
        id: 'runtimeKind',
        label: t('filters.images.runtimeChip'),
        value:
          gridQuery.runtimeKind && gridQuery.runtimeKind !== 'all' ? runtimeLabels[gridQuery.runtimeKind] : undefined,
        reset: 'all'
      },
      { id: 'androidVersion', label: t('filters.images.androidChip'), value: gridQuery.androidVersion || undefined },
      { id: 'architecture', label: t('filters.images.architecture'), value: gridQuery.architecture || undefined },
      {
        id: 'gmsMode',
        label: t('filters.images.googleServices'),
        value: gridQuery.gmsMode && gridQuery.gmsMode !== 'all' ? gmsLabels[gridQuery.gmsMode] : undefined,
        reset: 'all'
      }
    ],
    buildHref: buildImagesGridHref,
    rowId: dockerRowId
  })
  const { selected: selectedImages, showHost } = inventory
  const removal = useRuntimeRemoval<OnDockerHost<PlatformInventoryImage>>({
    resource: 'image',
    remove: removePlatformImagesAction,
    deselectItems: inventory.deselectItems,
    refresh: inventory.refresh
  })
  const { pendingRemove, setPendingRemove, busyId } = removal

  const pullImage = ({ hostId }: OnDockerHost<PlatformInventoryImage>, image: string) =>
    void pulls.pull({ registry: 'from-reference', image, hostId })

  const tUsage = useTranslations('platform.images')
  const columns = useMemo(() => createImageColumns(t, tUsage, { showHost }), [t, tUsage, showHost])

  return (
    <ImagePullsContext value={{ phases: pulls.phases, onPull: pullImage }}>
      <RuntimeInventoryGrid
        inventory={inventory}
        columns={columns}
        filters={
          <RuntimeImageFilters
            page={grid}
            query={inventory.query}
            onUpdate={inventory.pushGridParams}
          />
        }
        describe={image => ({
          title: imageDisplayName(image),
          detail: image.shortId,
          keywords: image.id,
          href: imageHref(image)
        })}
        details={image => <RuntimeImageDetails image={image} />}
        bulkActions={[
          {
            id: 'remove',
            icon: IconTrash,
            label: t('inventory.removeSelected'),
            menuLabel: t('inventory.removeSelectedCount', { count: selectedImages.length }),
            tone: 'danger',
            disabled: busyId === 'bulk',
            onSelect: () => setPendingRemove(selectedImages)
          }
        ]}
        rowContextMenu={row => {
          const reference = row.original.updateReference ?? row.original.repoTags[0]
          return (
            <>
              <ContextMenuItem asChild>
                <Link href={imageHref(row.original)}>
                  <IconEye className='size-4' />
                  {t('inventory.details')}
                </Link>
              </ContextMenuItem>
              <ContextMenuItem
                disabled={reference !== undefined && pulls.phases.has(imagePullKey(row.original.hostId, reference))}
                disabledReason={reference ? null : t('images.updates.noName')}
                onSelect={() => {
                  if (reference) pullImage(row.original, reference)
                }}
              >
                <IconDownload className='size-4' />
                {tDetails('image.pullAgain')}
              </ContextMenuItem>
              <ContextMenuSeparator />
              <ContextMenuItem
                variant='danger'
                onSelect={() => setPendingRemove([row.original])}
              >
                <IconTrash className='size-4' />
                {tCommon('remove')}
              </ContextMenuItem>
            </>
          )
        }}
      >
        <RuntimeImagePullList
          pulls={pulls.pulls}
          hosts={grid.hosts}
        />
      </RuntimeInventoryGrid>
      <RuntimeRemovalDialog
        resource='image'
        removal={removal}
        grid={grid}
        nameOf={imageDisplayName}
        description={
          pendingRemove?.some(image => image.applications.length > 0)
            ? t('images.removeDescriptionWithDevices')
            : t('images.removeDescription')
        }
      />
    </ImagePullsContext>
  )
}
