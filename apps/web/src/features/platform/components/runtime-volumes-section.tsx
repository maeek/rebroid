'use client'

import { useMemo, useState } from 'react'
import { IconDeviceMobile, IconEye, IconLoader2, IconRuler2 } from '@tabler/icons-react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { Notice } from '@/components/ui/notice'
import { OperationProgress } from '@/components/ui/operation-progress'
import { Section } from '@/components/ui/section'
import { toast } from '@/hooks/use-toast'
import { useVisibilityAwareInterval } from '@/hooks/use-visibility-aware-interval'
import { failureToastFields } from '@/lib/error-utils'
import { getBff } from '@/lib/http/bff'
import { measurePlatformVolumeSizesAction } from '@/server/orchestrator/platform/volume-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { parsePlatformInventorySort } from '@/shared/model/platform-inventory-sort'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useResourceGridController } from '@/shared/ui/data-grid/use-resource-grid-controller'
import { ResourceLink } from '@/shared/ui/resource-link'
import { PlatformResourceScopeFilter, RuntimeInventoryEmptyState } from './platform-resource-scope-filter'
import { RuntimeVolumeFilters } from './runtime-grid-filter-controls'
import { createInventoryFilters } from './runtime-grid-query-utils'
import {
  buildVolumesGridHref,
  hasUnavailableVolumeSizes,
  orphanedVolumesNotice,
  unmeasuredVolumeCount,
  volumeDeviceHref,
  volumeHref,
  volumeMeasurementProgress
} from './runtime-volumes-section-model'
import { createVolumeColumns } from './runtime-volumes-table-parts'
import type { PlatformVolumesGridQuery, PlatformVolumesGridResult } from '@/shared/contracts/platform'

const sizePollIntervalMs = 5_000

/** Keeps the server-rendered grid, replaced by polled sizes until the page renders new data. */
const useLiveVolumesGrid = (volumesGrid: PlatformVolumesGridResult, gridQuery: PlatformVolumesGridQuery) => {
  const [live, setLive] = useState({ source: volumesGrid, grid: volumesGrid })
  const [refreshQueued, setRefreshQueued] = useState(false)
  // The most volumes seen waiting at once in this measurement, so progress can show a share done.
  const [peak, setPeak] = useState(volumesGrid.summary.measuringCount)
  const grid = live.source === volumesGrid ? live.grid : volumesGrid
  const search = buildVolumesGridHref({ gridQuery, patch: {} }).slice('/runtime/volumes'.length)
  const measuring = refreshQueued || grid.summary.measuringCount > 0

  useVisibilityAwareInterval({
    enabled: measuring,
    // Right after a refresh, so its queued sizes show without waiting a full interval.
    immediate: refreshQueued,
    intervalMs: sizePollIntervalMs,
    task: async signal => {
      const next = await getBff<PlatformVolumesGridResult>(`/api/bff/platform/volumes${search}`, signal)
      setLive({ source: volumesGrid, grid: next })
      setPeak(current => (next.summary.measuringCount === 0 ? 0 : Math.max(current, next.summary.measuringCount)))
      setRefreshQueued(false)
    }
  })

  const [requesting, setRequesting] = useState(false)
  /** Measures the named volumes, or every volume when none are named. */
  const measureSizes = async (volumeNames?: string[]) => {
    setRequesting(true)
    try {
      const { volumeCount } = unwrapActionResult(await measurePlatformVolumeSizesAction(volumeNames))
      if (volumeCount === 0) {
        toast({ title: 'Nothing to measure', description: 'Those volumes no longer exist.' })
        return
      }
      setRefreshQueued(true)
      toast({
        title: volumeCount === 1 ? 'Measuring 1 volume' : `Measuring ${volumeCount} volumes`,
        description: 'Sizes fill in here as each batch finishes. You can leave this page.'
      })
    } catch (error) {
      toast({ title: 'Could not measure sizes', ...failureToastFields(error), variant: 'danger' })
    } finally {
      setRequesting(false)
    }
  }

  return {
    grid,
    measureSizes,
    requesting,
    progress: measuring ? volumeMeasurementProgress(grid.summary.measuringCount, peak) : null
  }
}

export const RuntimeVolumesSection = ({
  volumesGrid,
  gridQuery
}: {
  volumesGrid: PlatformVolumesGridResult
  gridQuery: PlatformVolumesGridQuery
}) => {
  const { grid, measureSizes, requesting, progress } = useLiveVolumesGrid(volumesGrid, gridQuery)
  const measureBusy = requesting || progress !== null
  const selectableItems = useMemo(() => grid.items.map(volume => ({ id: volume.name })), [grid.items])
  const {
    search,
    setSearch,
    query,
    isNavigating,
    selectedIds,
    setSelectedIds,
    selectedItems,
    sorting,
    pushGridParams,
    onSearch,
    onSortingChange
  } = useResourceGridController({
    items: selectableItems,
    gridQuery,
    parseSort: sort => parsePlatformInventorySort('volumes', sort),
    buildHref: buildVolumesGridHref
  })
  const selectedNames = selectedItems.map(item => item.id)
  const unmeasured = unmeasuredVolumeCount(grid.items)

  const ownership = query.ownership ?? 'managed'
  const columns = useMemo(() => createVolumeColumns({ showManaged: ownership !== 'managed' }), [ownership])
  const { add, activeFilters, resetFilters } = createInventoryFilters<PlatformVolumesGridQuery>(pushGridParams)
  add('driver', 'Driver', gridQuery.driver || undefined, undefined)
  add(
    'application',
    'Device',
    gridQuery.application ? (grid.facets.applicationNames[gridQuery.application] ?? gridQuery.application) : undefined,
    undefined
  )
  add('deviceStatus', 'Device status', gridQuery.deviceStatus === 'removed' ? 'Removed' : undefined, 'all')
  add('attachment', 'Containers', gridQuery.attachment === 'all' ? undefined : gridQuery.attachment, 'all')
  const orphans = orphanedVolumesNotice(grid.summary)
  const showingOrphans = gridQuery.deviceStatus === 'removed'

  return (
    <Section
      surface='plain'
      contentClassName='gap-4'
    >
      {progress ? (
        <Notice
          icon={<IconLoader2 className='size-5 motion-safe:animate-spin' />}
          title='Measuring volume sizes'
          description={progress.description}
        >
          {progress.percent === null ? null : (
            <OperationProgress
              value={progress.percent}
              label='Volume size measurement'
              className='mt-1'
            />
          )}
        </Notice>
      ) : null}
      {unmeasured > 0 && !progress && !hasUnavailableVolumeSizes(grid.items) ? (
        <Notice
          title={unmeasured === 1 ? '1 volume has not been measured' : `${unmeasured} volumes have not been measured`}
          description={
            <>
              Measuring reads every file in a volume, so Rebroid does it only when you ask. Measure sizes now, or
              schedule <strong className='font-medium'>Measure Docker volume sizes</strong> in{' '}
              <ResourceLink href='/platform/scheduler'>Maintenance tasks</ResourceLink>.
            </>
          }
          actions={
            <Button
              type='button'
              variant='outline'
              disabled={measureBusy}
              onClick={() => void measureSizes()}
            >
              Measure sizes
            </Button>
          }
        />
      ) : null}
      {hasUnavailableVolumeSizes(grid.items) ? (
        <Notice
          tone='warning'
          title='Volume sizes are unavailable'
          description='Sizes are measured by a helper container, and this orchestrator has no image for it. Run the orchestrator in its container, or set BACKUP_HELPER_IMAGE to an image with du and restart it.'
        />
      ) : null}
      {orphans ? (
        <Notice
          title={orphans.title}
          description={
            showingOrphans ? (
              <>
                Their data was kept{orphans.size ? ` (${orphans.size})` : ''}, and Rebroid doesn&apos;t delete it.
                Remove the ones you don&apos;t need with <code className='font-mono text-xs'>docker volume rm</code>, or
                change <ResourceLink href='/platform/runtime'>Android defaults</ResourceLink> to delete data with
                devices.
              </>
            ) : (
              `Their data was kept${orphans.size ? ` (${orphans.size})` : ''}. Review them to free space.`
            )
          }
          actions={
            <Button
              type='button'
              variant='outline'
              onClick={() => pushGridParams({ deviceStatus: showingOrphans ? 'all' : 'removed' })}
            >
              {showingOrphans ? 'Show all volumes' : 'Show only these'}
            </Button>
          }
        />
      ) : null}
      <DataGridWorkspace
        search={{
          value: search,
          applied: gridQuery.q ?? '',
          placeholder: 'Search volumes',
          items: () =>
            grid.items.map(volume => ({
              key: volume.name,
              title: volume.name,
              detail: volume.applicationName ?? volume.driver,
              keywords: [volume.profile, ...volume.containers.map(container => container.name)].join(' '),
              href: volumeHref(volume.name)
            })),
          onChange: setSearch,
          onSubmit: onSearch
        }}
        filter={{
          content: (
            <RuntimeVolumeFilters
              page={grid}
              query={query}
              onUpdate={pushGridParams}
            />
          ),
          title: 'Filter volumes',
          description: 'Narrow volumes by driver, device and the containers that mount them.',
          active: activeFilters,
          onReset: resetFilters
        }}
        selection={{
          count: selectedNames.length,
          actions: (
            <Button
              type='button'
              variant='ghost'
              disabled={measureBusy}
              onClick={() => void measureSizes(selectedNames)}
            >
              <IconRuler2 className='size-4' />
              Measure selected
            </Button>
          )
        }}
        updating={isNavigating}
        actions={
          <>
            <Button
              type='button'
              variant='ghost'
              disabled={measureBusy}
              aria-busy={measureBusy || undefined}
              title={progress ? 'Sizes are being measured' : 'Measure the size of every volume'}
              onClick={() => void measureSizes()}
            >
              {measureBusy ? (
                <IconLoader2 className='size-4 motion-safe:animate-spin' />
              ) : (
                <IconRuler2 className='size-4' />
              )}
              Measure sizes
            </Button>
            <PlatformResourceScopeFilter
              value={ownership}
              onValueChange={next => pushGridParams({ ownership: next })}
            />
          </>
        }
      >
        <DataGrid
          columns={columns}
          data={grid.items}
          virtualized={{ fillPage: true, label: 'Docker volumes', resetKey: JSON.stringify(gridQuery) }}
          getRowId={volume => volume.name}
          sorting={sorting}
          onSortingChange={onSortingChange}
          emptyState={
            <RuntimeInventoryEmptyState
              resource='volumes'
              ownership={gridQuery.ownership}
              onShowAll={() => pushGridParams({ ownership: 'all' })}
            />
          }
          selection={{
            selectAllLimit: 1000,
            selectedIds,
            onSelectedIdsChange: setSelectedIds
          }}
          rowContextMenu={row => {
            const deviceHref = volumeDeviceHref(row.original)
            const hasBulkSelection = selectedIds.has(row.original.name) && selectedNames.length > 1
            return (
              <>
                {hasBulkSelection ? (
                  <ContextMenuItem
                    disabled={measureBusy}
                    onSelect={() => void measureSizes(selectedNames)}
                  >
                    <IconRuler2 className='size-4' />
                    Measure selected ({selectedNames.length})
                  </ContextMenuItem>
                ) : null}
                <ContextMenuItem asChild>
                  <Link href={volumeHref(row.original.name)}>
                    <IconEye className='size-4' />
                    Details
                  </Link>
                </ContextMenuItem>
                {deviceHref ? (
                  <ContextMenuItem asChild>
                    <Link href={deviceHref}>
                      <IconDeviceMobile className='size-4' />
                      Open device
                    </Link>
                  </ContextMenuItem>
                ) : null}
                <ContextMenuItem
                  disabled={measureBusy}
                  onSelect={() => void measureSizes([row.original.name])}
                >
                  <IconRuler2 className='size-4' />
                  Measure size
                </ContextMenuItem>
              </>
            )
          }}
        />
      </DataGridWorkspace>
    </Section>
  )
}
