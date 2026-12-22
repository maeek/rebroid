'use client'

import { useMemo } from 'react'
import { IconEye, IconTrash } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { Section } from '@/components/ui/section'
import { removePlatformImagesAction } from '@/server/orchestrator/platform/image-actions'
import { parsePlatformInventorySort } from '@/shared/model/platform-inventory-sort'
import { imageDisplayName } from '@/shared/model/runtime-image/image-display-name'
import { pagePath } from '@/shared/navigation/path'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useResourceGridController } from '@/shared/ui/data-grid/use-resource-grid-controller'
import { useRuntimeRemoval } from '../hooks/use-runtime-removal'
import { RuntimeInventoryEmptyState, PlatformResourceScopeFilter } from './platform-resource-scope-filter'
import { RuntimeImageFilters } from './runtime-grid-filter-controls'
import { createInventoryFilters } from './runtime-grid-query-utils'
import { buildImagesGridHref, canRemoveSelectedImages } from './runtime-images-section-model'
import { createImageColumns } from './runtime-images-table-parts'
import { useRemoveResourceCopy } from './runtime-remove-copy'
import type {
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
  const removeResourceCopy = useRemoveResourceCopy()
  const {
    search,
    setSearch,
    query,
    isNavigating,
    selectedIds,
    setSelectedIds,
    selectedItems: selectedImages,
    sorting,
    pushGridParams,
    onSearch,
    onSortingChange,
    deselectItems,
    refresh
  } = useResourceGridController({
    items: imagesGrid.items,
    gridQuery,
    parseSort: sort => parsePlatformInventorySort('images', sort),
    buildHref: buildImagesGridHref
  })
  const { pendingRemove, setPendingRemove, busyId, confirmRemoval } = useRuntimeRemoval<PlatformInventoryImage>({
    resource: 'image',
    remove: removePlatformImagesAction,
    deselectItems,
    refresh
  })

  const tUsage = useTranslations('platform.images')
  const columns = useMemo(() => createImageColumns(t, tUsage), [t, tUsage])
  const { add, activeFilters, resetFilters } = createInventoryFilters<PlatformImagesGridQuery>(pushGridParams)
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
  const removeCopy = removeResourceCopy('image', pendingRemove?.map(imageDisplayName) ?? [])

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
            scope: 'images',
            placeholder: t('inventory.search.images'),
            items: () =>
              imagesGrid.items.map(image => ({
                key: image.id,
                title: imageDisplayName(image),
                detail: image.shortId,
                keywords: image.id,
                href: pagePath('/admin/docker/images/[id]', { id: image.id })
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
            getRowId={image => image.id}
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
                onShowAll={() => pushGridParams({ ownership: 'all' })}
              />
            }
            rowContextMenu={row => {
              const hasBulkSelection = selectedIds.has(row.original.id) && selectedImages.length > 1
              return (
                <>
                  {hasBulkSelection ? (
                    <ContextMenuItem
                      className='text-danger focus:text-danger'
                      disabled={busyId === 'bulk'}
                      onSelect={() => setPendingRemove(selectedImages)}
                    >
                      <IconTrash className='size-4' />
                      {t('inventory.removeSelectedCount', { count: selectedImages.length })}
                    </ContextMenuItem>
                  ) : null}
                  <ContextMenuItem asChild>
                    <Link href={pagePath('/admin/docker/images/[id]', { id: row.original.id })}>
                      <IconEye className='size-4' />
                      {t('inventory.details')}
                    </Link>
                  </ContextMenuItem>
                  <ContextMenuItem
                    className='text-danger focus:text-danger'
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
