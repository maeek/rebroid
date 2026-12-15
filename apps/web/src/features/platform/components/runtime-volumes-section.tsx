'use client'

import { useMemo, useState } from 'react'
import { IconDeviceMobile, IconEye, IconLoader2, IconPlayerStop, IconRuler2, IconTrash } from '@tabler/icons-react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { Notice } from '@/components/ui/notice'
import { OperationProgress } from '@/components/ui/operation-progress'
import { Section } from '@/components/ui/section'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { useVisibilityAwareInterval } from '@/hooks/use-visibility-aware-interval'
import { getBff } from '@/lib/http/bff'
import {
  cancelPlatformVolumeSizeMeasurementAction,
  measurePlatformVolumeSizesAction,
  removePlatformVolumeAction
} from '@/server/orchestrator/platform/volume-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { parsePlatformInventorySort } from '@/shared/model/platform-inventory-sort'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useResourceGridController } from '@/shared/ui/data-grid/use-resource-grid-controller'
import { ResourceLink } from '@/shared/ui/resource-link'
import { useRuntimeRemoval } from '../hooks/use-runtime-removal'
import { PlatformResourceScopeFilter, RuntimeInventoryEmptyState } from './platform-resource-scope-filter'
import { RuntimeVolumeFilters } from './runtime-grid-filter-controls'
import { createInventoryFilters } from './runtime-grid-query-utils'
import { removeResourceCopy } from './runtime-remove-copy'
import {
  buildVolumesGridHref,
  hasUnavailableVolumeSizes,
  orphanedVolumesNotice,
  unmeasuredVolumeNames,
  volumeDeviceHref,
  volumeNameBatches,
  volumeHref,
  volumeMeasurementProgress,
  volumeRemovalBlocker
} from './runtime-volumes-section-model'
import { createVolumeColumns } from './runtime-volumes-table-parts'
import type { PlatformVolumesGridQuery, PlatformVolumesGridResult } from '@/shared/contracts/platform'

type RemovableVolume = { id: string }

const sizePollIntervalMs = 5_000

const measuringTitle = (count: number) => (count === 1 ? 'Measuring 1 volume' : `Measuring ${count} volumes`)

const measureFailureTitle = (accepted: number) => {
  if (accepted === 0) return 'Could not measure sizes'
  return `${measuringTitle(accepted)}, but could not queue the rest`
}

/** Keeps the server-rendered grid, replaced by polled sizes until the page renders new data. */
const useLiveVolumesGrid = (volumesGrid: PlatformVolumesGridResult, gridQuery: PlatformVolumesGridQuery) => {
  const failureText = useFailureText()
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
  /** Measures the named volumes: the ones shown, selected or clicked, never every volume. */
  const measureSizes = async (volumeNames: string[]) => {
    if (volumeNames.length === 0) return
    setRequesting(true)
    // Volumes the orchestrator already accepted, so a later failed batch doesn't hide their progress.
    let volumeCount = 0
    try {
      for (const batch of volumeNameBatches(volumeNames)) {
        volumeCount += unwrapActionResult(await measurePlatformVolumeSizesAction(batch)).volumeCount
      }
      if (volumeCount === 0) {
        toast({ title: 'Nothing to measure', description: 'Those volumes no longer exist.' })
        return
      }
      setRefreshQueued(true)
      toast({
        title: measuringTitle(volumeCount),
        description: 'Sizes fill in here as each batch finishes. You can leave this page.'
      })
    } catch (error) {
      if (volumeCount > 0) setRefreshQueued(true)
      toast({ title: measureFailureTitle(volumeCount), ...failureText.toastFields(error), variant: 'danger' })
    } finally {
      setRequesting(false)
    }
  }

  const [stopping, setStopping] = useState(false)
  const stopMeasuring = async () => {
    setStopping(true)
    try {
      const { cancelled } = unwrapActionResult(await cancelPlatformVolumeSizeMeasurementAction())
      setRefreshQueued(true)
      toast(
        cancelled
          ? { title: 'Stopped measuring', description: 'Volumes measured so far keep their new sizes.' }
          : { title: 'Nothing to stop', description: 'The measurement had already finished.' }
      )
    } catch (error) {
      toast({ title: 'Could not stop measuring', ...failureText.toastFields(error), variant: 'danger' })
    } finally {
      setStopping(false)
    }
  }

  return {
    grid,
    measureSizes,
    stopMeasuring,
    stopping,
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
  const { grid, measureSizes, stopMeasuring, stopping, requesting, progress } = useLiveVolumesGrid(
    volumesGrid,
    gridQuery
  )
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
    onSortingChange,
    deselectItems,
    refresh
  } = useResourceGridController({
    items: selectableItems,
    gridQuery,
    parseSort: sort => parsePlatformInventorySort('volumes', sort),
    buildHref: buildVolumesGridHref
  })
  const selectedNames = selectedItems.map(item => item.id)
  const { pendingRemove, setPendingRemove, busyId, confirmRemoval } = useRuntimeRemoval<RemovableVolume>({
    resource: 'volume',
    remove: removePlatformVolumeAction,
    deselectItems,
    refresh
  })
  const removableSelected = grid.items
    .filter(volume => selectedIds.has(volume.name) && volumeRemovalBlocker(volume) === null)
    .map(volume => ({ id: volume.name }))
  const keptCount = selectedNames.length - removableSelected.length
  const removeBusy = busyId !== null
  // Selected volumes that stay because they are in use, shown in the confirmation.
  const [keptOnRemove, setKeptOnRemove] = useState(0)
  const askToRemove = (volumes: RemovableVolume[], kept = 0) => {
    if (volumes.length === 0) return
    setKeptOnRemove(kept)
    setPendingRemove(volumes)
  }
  const unmeasured = unmeasuredVolumeNames(grid.items)
  const shownNames = grid.items.map(volume => volume.name)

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
  const removeCopy = removeResourceCopy('volume', pendingRemove?.map(volume => volume.id) ?? [])

  return (
    <>
      <Section
        surface='plain'
        contentClassName='gap-4'
      >
        {progress ? (
          <Notice
            icon={<IconLoader2 className='size-5 motion-safe:animate-spin' />}
            title='Measuring volume sizes'
            description={progress.description}
            actions={
              <Button
                type='button'
                variant='outline'
                disabled={stopping}
                aria-busy={stopping || undefined}
                onClick={() => void stopMeasuring()}
              >
                {stopping ? (
                  <IconLoader2 className='size-4 motion-safe:animate-spin' />
                ) : (
                  <IconPlayerStop className='size-4' />
                )}
                Stop
              </Button>
            }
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
        {unmeasured.length > 0 && !progress && !hasUnavailableVolumeSizes(grid.items) ? (
          <Notice
            title={
              unmeasured.length === 1
                ? '1 volume has not been measured'
                : `${unmeasured.length} volumes have not been measured`
            }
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
                onClick={() => void measureSizes(unmeasured)}
              >
                {unmeasured.length === 1 ? 'Measure it' : `Measure these ${unmeasured.length}`}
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
                  Their data was kept{orphans.size ? ` (${orphans.size})` : ''}. Select the ones you don&apos;t need and
                  choose <strong className='font-medium'>Remove selected</strong>, or change{' '}
                  <ResourceLink href='/platform/runtime'>Android defaults</ResourceLink> to delete data with devices.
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
            scope: 'volumes',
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
              <>
                <Button
                  type='button'
                  variant='ghost'
                  disabled={measureBusy}
                  onClick={() => void measureSizes(selectedNames)}
                >
                  <IconRuler2 className='size-4' />
                  Measure selected
                </Button>
                <Button
                  type='button'
                  variant='danger-ghost'
                  disabled={removeBusy || removableSelected.length === 0}
                  title={
                    removableSelected.length === 0
                      ? 'The selected volumes are in use or hold data of existing devices'
                      : undefined
                  }
                  onClick={() => askToRemove(removableSelected, keptCount)}
                >
                  <IconTrash className='size-4' />
                  Remove selected
                </Button>
              </>
            )
          }}
          updating={isNavigating}
          actions={
            <>
              <Button
                type='button'
                variant='ghost'
                disabled={measureBusy || shownNames.length === 0}
                aria-busy={measureBusy || undefined}
                title={progress ? 'Sizes are being measured' : 'Measure the volumes shown here'}
                onClick={() => void measureSizes(shownNames)}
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
                    <>
                      <ContextMenuItem
                        disabled={measureBusy}
                        onSelect={() => void measureSizes(selectedNames)}
                      >
                        <IconRuler2 className='size-4' />
                        Measure selected ({selectedNames.length})
                      </ContextMenuItem>
                      <ContextMenuItem
                        className='text-danger focus:text-danger'
                        disabled={removeBusy || removableSelected.length === 0}
                        onSelect={() => askToRemove(removableSelected, keptCount)}
                      >
                        <IconTrash className='size-4' />
                        Remove selected ({removableSelected.length})
                      </ContextMenuItem>
                    </>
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
                  <ContextMenuItem
                    className='text-danger focus:text-danger'
                    disabled={removeBusy || volumeRemovalBlocker(row.original) !== null}
                    onSelect={() => askToRemove([{ id: row.original.name }])}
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
        description={removeDialogDescription(pendingRemove?.length ?? 0, keptOnRemove)}
        confirmLabel={removeCopy.confirmLabel}
        pendingLabel='Removing…'
        pending={removeBusy}
        onOpenChange={open => {
          if (!open) setPendingRemove(null)
        }}
        onConfirm={() => void confirmRemoval()}
      />
    </>
  )
}

const keptVolumesNote = (kept: number) => {
  if (kept === 0) return ''
  const volumes = kept === 1 ? '1 selected volume is' : `${kept} selected volumes are`
  return ` ${volumes} in use or hold data of existing devices, and stay.`
}

const removeDialogDescription = (count: number, kept: number) => {
  const data = count === 1 ? 'Its data is deleted' : 'Their data is deleted'
  return `${data} from Docker and can't be recovered, except from a backup.${keptVolumesNote(kept)}`
}
