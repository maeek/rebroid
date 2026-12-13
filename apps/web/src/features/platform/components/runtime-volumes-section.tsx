'use client'

import { useMemo, useState } from 'react'
import { IconDeviceMobile, IconRefresh } from '@tabler/icons-react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { toast } from '@/hooks/use-toast'
import { useVisibilityAwareInterval } from '@/hooks/use-visibility-aware-interval'
import { failureToastFields } from '@/lib/error-utils'
import { getBff } from '@/lib/http/bff'
import { refreshPlatformVolumeSizesAction } from '@/server/orchestrator/platform/volume-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { parsePlatformInventorySort } from '@/shared/model/platform-inventory-sort'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useResourceGridController } from '@/shared/ui/data-grid/use-resource-grid-controller'
import { PlatformResourceScopeFilter, RuntimeInventoryEmptyState } from './platform-resource-scope-filter'
import { RuntimeVolumeFilters } from './runtime-grid-filter-controls'
import { createInventoryFilters } from './runtime-grid-query-utils'
import {
  buildVolumesGridHref,
  hasPendingVolumeSizes,
  hasUnavailableVolumeSizes,
  volumeDeviceHref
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
  const grid = live.source === volumesGrid ? live.grid : volumesGrid
  const search = buildVolumesGridHref({ gridQuery, patch: {} }).slice('/runtime/volumes'.length)

  useVisibilityAwareInterval({
    enabled: refreshQueued || hasPendingVolumeSizes(grid.items),
    intervalMs: sizePollIntervalMs,
    task: async signal => {
      const next = await getBff<PlatformVolumesGridResult>(`/api/bff/platform/volumes${search}`, signal)
      setLive({ source: volumesGrid, grid: next })
      setRefreshQueued(false)
    }
  })

  const [requesting, setRequesting] = useState(false)
  const refreshSizes = async () => {
    setRequesting(true)
    try {
      unwrapActionResult(await refreshPlatformVolumeSizesAction())
      setRefreshQueued(true)
      toast({ title: 'Size measurement queued', description: 'Sizes update here when it finishes.' })
    } catch (error) {
      toast({ title: 'Could not refresh sizes', ...failureToastFields(error), variant: 'danger' })
    } finally {
      setRequesting(false)
    }
  }

  return { grid, refreshSizes, requesting }
}

export const RuntimeVolumesSection = ({
  volumesGrid,
  gridQuery
}: {
  volumesGrid: PlatformVolumesGridResult
  gridQuery: PlatformVolumesGridQuery
}) => {
  const { grid, refreshSizes, requesting } = useLiveVolumesGrid(volumesGrid, gridQuery)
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
  add('attachment', 'Containers', gridQuery.attachment === 'all' ? undefined : gridQuery.attachment, 'all')

  return (
    <Section
      surface='plain'
      contentClassName='gap-4'
    >
      {hasUnavailableVolumeSizes(grid.items) ? (
        <Notice
          title='Volume sizes are unavailable'
          description='Rebroid measures sizes with a short-lived helper container. Run the orchestrator in its container, or set BACKUP_HELPER_IMAGE to an image with du.'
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
              disabled={requesting}
              onClick={() => void refreshSizes()}
            >
              <IconRefresh className='size-4' />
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
                  disabled={requesting}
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
