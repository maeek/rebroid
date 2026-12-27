'use client'

import { useMemo } from 'react'
import { IconDownload, IconEye, IconTrash } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { Section } from '@/components/ui/section'
import { removePlatformImagesAction } from '@/server/orchestrator/platform/image-actions'
import { dockerRowId, withHostName } from '@/shared/model/platform/docker-host'
import { parsePlatformInventorySort } from '@/shared/model/platform-inventory-sort'
import { imageDisplayName } from '@/shared/model/runtime-image/image-display-name'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useResourceGridController } from '@/shared/ui/data-grid/use-resource-grid-controller'
import { useRuntimeRemoval } from '../hooks/use-runtime-removal'
import { RuntimeInventoryEmptyState, PlatformResourceScopeFilter } from './platform-resource-scope-filter'
import { RuntimeImageFilters } from './runtime-grid-filter-controls'
import { createInventoryFilters, hostFilterLabel } from './runtime-grid-query-utils'
import { RuntimeImagePullNotice, RuntimeImagePullStatus } from './runtime-image-pull-notice'
import { buildImagesGridHref, canRemoveSelectedImages, imageHref } from './runtime-images-section-model'
import { createImageColumns } from './runtime-images-table-parts'
import { useRemoveResourceCopy } from './runtime-remove-copy'
import { UnavailableHostsNotice } from './unavailable-hosts-notice'
import { useRuntimeImagePull } from './use-runtime-image-pull'
import type {
  OnDockerHost,
  PlatformImagesGridQuery,
  PlatformImagesGridResult,
  PlatformInventoryImage
} from '@/shared/contracts/platform'

export const RuntimeImagesSection = ({
  imagesGrid,
  gridQuery
}: {
  imagesGrid: PlatformImagesGridResult
  gridQuery: PlatformImagesGridQuery
}) => {
  const t = useTranslations('platform')
  const tCommon = useTranslations('common.actions')
  const tDetails = useTranslations('platformDetails')
  const removeResourceCopy = useRemoveResourceCopy()
  const rows = useMemo(() => imagesGrid.items.map(image => ({ id: dockerRowId(image) })), [imagesGrid.items])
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
    parseSort: sort => parsePlatformInventorySort('images', sort),
    buildHref: buildImagesGridHref
  })
  const selectedImages = imagesGrid.items.filter(image => selectedIds.has(dockerRowId(image)))
  const { pendingRemove, setPendingRemove, busyId, confirmRemoval } = useRuntimeRemoval<
    OnDockerHost<PlatformInventoryImage>
  >({
    resource: 'image',
    remove: removePlatformImagesAction,
    deselectItems,
    refresh
  })

  const pull = useRuntimeImagePull(refresh)

  const tUsage = useTranslations('platform.images')
  const showHost = imagesGrid.hosts.length > 1
  const columns = useMemo(() => createImageColumns(t, tUsage, { showHost }), [t, tUsage, showHost])
  const { add, activeFilters, resetFilters } = createInventoryFilters<PlatformImagesGridQuery>(pushGridParams)
  add('host', t('filters.host'), hostFilterLabel(imagesGrid, gridQuery.host), undefined)
  const usageLabels = {
    'in-use': t('filters.images.inUse'),
    unused: t('filters.images.unused'),
    unknown: t('filters.images.unknownUsage')
  }
  const runtimeLabels = { redroid: 'Redroid', generic: t('filters.images.generic') }
  const gmsLabels = { none: t('filters.images.noGoogleServices'), microg: 'microG', gapps: 'Google Play' }
  add(
    'usage',
    t('filters.images.usage'),
    gridQuery.usage && gridQuery.usage !== 'all' ? usageLabels[gridQuery.usage] : undefined,
    'all'
  )
  add(
    'runtimeKind',
    t('filters.images.runtimeChip'),
    gridQuery.runtimeKind && gridQuery.runtimeKind !== 'all' ? runtimeLabels[gridQuery.runtimeKind] : undefined,
    'all'
  )
  add('androidVersion', t('filters.images.androidChip'), gridQuery.androidVersion || undefined, undefined)
  add('architecture', t('filters.images.architecture'), gridQuery.architecture || undefined, undefined)
  add(
    'gmsMode',
    t('filters.images.googleServices'),
    gridQuery.gmsMode && gridQuery.gmsMode !== 'all' ? gmsLabels[gridQuery.gmsMode] : undefined,
    'all'
  )
  const removeCopy = removeResourceCopy(
    'image',
    pendingRemove?.map(image => withHostName(imagesGrid, image, imageDisplayName(image))) ?? []
  )

  return (
    <>
      <Section
        surface='plain'
        contentClassName='gap-4'
      >
        <UnavailableHostsNotice
          resource='images'
          hosts={imagesGrid.unavailableHosts}
        />
        <RuntimeImagePullStatus
          pending={pull.pending}
          status={pull.status}
          stale={pull.stale}
        />
        {pull.failure ? <RuntimeImagePullNotice failure={pull.failure} /> : null}
        <DataGridWorkspace
          search={{
            value: search,
            applied: gridQuery.q ?? '',
            scope: 'images',
            placeholder: t('inventory.search.images'),
            items: () =>
              imagesGrid.items.map(image => ({
                key: dockerRowId(image),
                title: imageDisplayName(image),
                detail: withHostName(imagesGrid, image, image.shortId),
                keywords: image.id,
                href: imageHref(image)
              })),
            onChange: setSearch,
            onSubmit: onSearch
          }}
          filter={{
            content: (
              <RuntimeImageFilters
                page={imagesGrid}
                query={query}
                onUpdate={pushGridParams}
              />
            ),
            title: t('filters.images.title'),
            description: t('filters.images.description'),
            active: activeFilters,
            onReset: resetFilters
          }}
          selection={{
            count: selectedImages.length,
            actions: (
              <Button
                type='button'
                variant='danger-ghost'
                disabled={busyId === 'bulk' || !canRemoveSelectedImages(selectedImages)}
                onClick={() => setPendingRemove(selectedImages)}
              >
                {t('inventory.removeSelected')}
              </Button>
            )
          }}
          updating={isNavigating}
          actions={
            <PlatformResourceScopeFilter
              value={query.ownership ?? 'managed'}
              onValueChange={ownership => pushGridParams({ ownership })}
            />
          }
        >
          <DataGrid
            columns={columns}
            data={imagesGrid.items}
            virtualized={{
              fillPage: true,
              label: t('inventory.gridLabel.images'),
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
                resource='images'
                ownership={gridQuery.ownership}
                grid={imagesGrid}
                host={gridQuery.host}
                onShowAll={() => pushGridParams({ ownership: 'all' })}
                onShowAllHosts={() => pushGridParams({ host: undefined })}
              />
            }
            rowContextMenu={row => {
              const hasBulkSelection = selectedIds.has(dockerRowId(row.original)) && selectedImages.length > 1
              const pullReference = row.original.repoTags[0] ?? row.original.repoDigests[0]
              return (
                <>
                  {hasBulkSelection ? (
                    <>
                      <ContextMenuItem
                        variant='danger'
                        disabled={busyId === 'bulk'}
                        onSelect={() => setPendingRemove(selectedImages)}
                      >
                        <IconTrash className='size-4' />
                        {t('inventory.removeSelectedCount', { count: selectedImages.length })}
                      </ContextMenuItem>
                      <ContextMenuSeparator />
                    </>
                  ) : null}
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
          />
        </DataGridWorkspace>
      </Section>

      <ConfirmMutationDialog
        open={Boolean(pendingRemove)}
        title={removeCopy.title}
        description={
          pendingRemove?.some(image => image.applications.length > 0)
            ? t('images.removeDescriptionWithDevices')
            : t('images.removeDescription')
        }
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
