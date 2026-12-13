'use client'

import { useMemo, useState } from 'react'
import { IconDeviceMobile, IconLoader2, IconRefresh } from '@tabler/icons-react'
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
import { cn } from '@/lib/utils'
import { refreshPlatformVolumeSizesAction } from '@/server/orchestrator/platform/volume-actions'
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
  volumeDeviceHref,
  volumeMeasurementProgress
} from './runtime-volumes-section-model'
import { createVolumeColumns } from './runtime-volumes-table-parts'
import type { PlatformVolumesGridQuery, PlatformVolumesGridResult } from '@/shared/contracts/platform'

const sizePollIntervalMs = 5_000
// The grid is read-only, so no row is ever selected.
const noSelectableItems: { id: string }[] = []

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
  const refreshSizes = async () => {
    setRequesting(true)
    try {
      unwrapActionResult(await refreshPlatformVolumeSizesAction())
      setRefreshQueued(true)
      toast({
        title: 'Measuring volume sizes',
        description: 'Sizes fill in here as each batch finishes. You can leave this page.'
      })
    } catch (error) {
      toast({ title: 'Could not refresh sizes', ...failureToastFields(error), variant: 'danger' })
    } finally {
      setRequesting(false)
    }
  }

  return {
    grid,
    refreshSizes,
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
  const { grid, refreshSizes, requesting, progress } = useLiveVolumesGrid(volumesGrid, gridQuery)
  const refreshBusy = requesting || progress !== null
  const { search, setSearch, query, isNavigating, sorting, pushGridParams, onSearch, onSortingChange } =
    useResourceGridController({
      items: noSelectableItems,
      gridQuery,
      parseSort: sort => parsePlatformInventorySort('volumes', sort),
      buildHref: buildVolumesGridHref
    })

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
              href: volumeDeviceHref(volume)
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
        updating={isNavigating}
        actions={
          <>
            <Button
              type='button'
              variant='ghost'
              disabled={refreshBusy}
              aria-busy={refreshBusy || undefined}
              title={progress ? 'Sizes are being measured' : 'Measure every volume again'}
              onClick={() => void refreshSizes()}
            >
              <IconRefresh className={cn('size-4', refreshBusy && 'motion-safe:animate-spin')} />
              Refresh sizes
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
          rowContextMenu={row => {
            const deviceHref = volumeDeviceHref(row.original)
            return (
              <>
                {deviceHref ? (
                  <ContextMenuItem asChild>
                    <Link href={deviceHref}>
                      <IconDeviceMobile className='size-4' />
                      Open device
                    </Link>
                  </ContextMenuItem>
                ) : null}
                <ContextMenuItem
                  disabled={refreshBusy}
                  onSelect={() => void refreshSizes()}
                >
                  <IconRefresh className='size-4' />
                  Refresh all sizes
                </ContextMenuItem>
              </>
            )
          }}
        />
      </DataGridWorkspace>
    </Section>
  )
}
