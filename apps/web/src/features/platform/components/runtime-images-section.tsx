'use client'

import { useMemo } from 'react'
import { IconEye, IconTrash } from '@tabler/icons-react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { Section } from '@/components/ui/section'
import { removePlatformImageAction } from '@/server/orchestrator/platform/image-actions'
import { parsePlatformInventorySort } from '@/shared/model/platform-inventory-sort'
import { imageDisplayName } from '@/shared/model/runtime-image/image-display-name'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useResourceGridController } from '@/shared/ui/data-grid/use-resource-grid-controller'
import { useRuntimeRemoval } from '../hooks/use-runtime-removal'
import { RuntimeInventoryEmptyState, PlatformResourceScopeFilter } from './platform-resource-scope-filter'
import { RuntimeImageFilters } from './runtime-grid-filter-controls'
import { createInventoryFilters } from './runtime-grid-query-utils'
import { buildImagesGridHref, canRemoveSelectedImages, getImageRemoveDialogLabel } from './runtime-images-section-model'
import { createImageColumns } from './runtime-images-table-parts'
import { removeResourceCopy } from './runtime-remove-copy'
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
    remove: removePlatformImageAction,
    deselectItems,
    refresh
  })

  const columns = useMemo(() => createImageColumns(), [])
  const { add, activeFilters, resetFilters } = createInventoryFilters<PlatformImagesGridQuery>(pushGridParams)
  add('usage', 'Usage', gridQuery.usage === 'all' ? undefined : gridQuery.usage, 'all')
  add('runtimeKind', 'Runtime', gridQuery.runtimeKind === 'all' ? undefined : gridQuery.runtimeKind, 'all')
  add('androidVersion', 'Android', gridQuery.androidVersion || undefined, undefined)
  add('architecture', 'Architecture', gridQuery.architecture || undefined, undefined)
  add('gmsMode', 'Google services', gridQuery.gmsMode === 'all' ? undefined : gridQuery.gmsMode, 'all')
  const removeCopy = removeResourceCopy('image', pendingRemove?.map(getImageRemoveDialogLabel) ?? [])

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
            placeholder: 'Search images',
            items: () =>
              imagesGrid.items.map(image => ({
                key: image.id,
                title: imageDisplayName(image),
                detail: image.shortId,
                keywords: image.id,
                href: `/runtime/images/${encodeURIComponent(image.id)}`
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
            title: 'Filter images',
            description: 'Find images by ownership, usage, and Android runtime compatibility.',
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
                Remove selected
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
            virtualized={{ fillPage: true, label: 'Docker images', resetKey: JSON.stringify(gridQuery) }}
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
                      Remove selected ({selectedImages.length})
                    </ContextMenuItem>
                  ) : null}
                  <ContextMenuItem asChild>
                    <Link href={`/runtime/images/${encodeURIComponent(row.original.id)}`}>
                      <IconEye className='size-4' />
                      Details
                    </Link>
                  </ContextMenuItem>
                  <ContextMenuItem
                    className='text-danger focus:text-danger'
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
        description={
          pendingRemove?.some(image => image.applications.length > 0)
            ? 'Permanently remove image data from Docker. Images used by containers may require additional cleanup. Devices configured to run these images must pull them again before starting.'
            : 'Permanently remove image data from Docker. Images used by containers may require additional cleanup.'
        }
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
