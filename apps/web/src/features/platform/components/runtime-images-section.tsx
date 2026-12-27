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
import { RuntimeImageFilters } from './runtime-grid-filter-controls'
import { RuntimeImagePullNotice, RuntimeImagePullStatus } from './runtime-image-pull-notice'
import { buildImagesGridHref, imageHref } from './runtime-images-section-model'
import { createImageColumns } from './runtime-images-table-parts'
import { RuntimeInventoryGrid } from './runtime-inventory-grid'
import { RuntimeRemovalDialog } from './runtime-removal-dialog'
import { useRuntimeImagePull } from './use-runtime-image-pull'
import type {
  OnDockerHost,
  PlatformImagesGridQuery,
  PlatformImagesGridResult,
  PlatformInventoryImage
} from '@/shared/contracts/platform'

export const RuntimeImagesSection = ({
  grid,
  gridQuery
}: {
  grid: PlatformImagesGridResult
  gridQuery: PlatformImagesGridQuery
}) => {
  const t = useTranslations('platform')
  const tCommon = useTranslations('common.actions')
  const tDetails = useTranslations('platformDetails')
  const usageLabels = {
    'in-use': t('filters.images.inUse'),
    unused: t('filters.images.unused'),
    unknown: t('filters.images.unknownUsage')
  }
  const runtimeLabels = { redroid: 'Redroid', generic: t('filters.images.generic') }
  const gmsLabels = { none: t('filters.images.noGoogleServices'), microg: 'microG', gapps: 'Google Play' }
  const inventory = useRuntimeInventory({
    resource: 'images',
    grid,
    gridQuery,
    filters: [
      {
        id: 'usage',
        label: t('filters.images.usage'),
        value: gridQuery.usage && gridQuery.usage !== 'all' ? usageLabels[gridQuery.usage] : undefined,
        reset: 'all'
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

  const pull = useRuntimeImagePull(inventory.refresh)

  const tUsage = useTranslations('platform.images')
  const columns = useMemo(() => createImageColumns(t, tUsage, { showHost }), [t, tUsage, showHost])

  return (
    <>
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
          const pullReference = row.original.repoTags[0] ?? row.original.repoDigests[0]
          return (
            <>
              <ContextMenuItem asChild>
                <Link href={imageHref(row.original)}>
                  <IconEye className='size-4' />
                  {t('inventory.details')}
                </Link>
              </ContextMenuItem>
              <ContextMenuItem
                disabled={pull.pending}
                disabledReason={pullReference ? null : tDetails('image.noReferenceDescription')}
                onSelect={() => {
                  if (pullReference) void pull.start('from-reference', pullReference, row.original.hostId)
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
        <RuntimeImagePullStatus
          pending={pull.pending}
          status={pull.status}
          stale={pull.stale}
        />
        {pull.failure ? <RuntimeImagePullNotice failure={pull.failure} /> : null}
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
    </>
  )
}
