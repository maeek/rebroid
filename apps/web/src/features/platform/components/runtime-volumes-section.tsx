'use client'

import { useMemo, useState } from 'react'
import { IconDeviceMobile, IconEye, IconLoader2, IconPlayerStop, IconRuler2, IconTrash } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { Notice } from '@/components/ui/notice'
import { OperationProgress } from '@/components/ui/operation-progress'
import { Section } from '@/components/ui/section'
import { useAction } from '@/hooks/use-action'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { useVisibilityAwareInterval } from '@/hooks/use-visibility-aware-interval'
import { getBff } from '@/lib/http/bff'
import { useFormatters } from '@/lib/use-formatters'
import {
  cancelPlatformVolumeSizeMeasurementAction,
  measurePlatformVolumeSizesAction,
  removePlatformVolumesAction
} from '@/server/orchestrator/platform/volume-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { dockerRowId, isLocalDockerHost, withHostName } from '@/shared/model/platform/docker-host'
import { parsePlatformInventorySort } from '@/shared/model/platform-inventory-sort'
import { pagePath } from '@/shared/navigation/path'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useResourceGridController } from '@/shared/ui/data-grid/use-resource-grid-controller'
import { ResourceLink } from '@/shared/ui/resource-link'
import { useRuntimeRemoval } from '../hooks/use-runtime-removal'
import { PlatformResourceScopeFilter, RuntimeInventoryEmptyState } from './platform-resource-scope-filter'
import { RuntimeVolumeFilters } from './runtime-grid-filter-controls'
import { createInventoryFilters, hostFilterLabel } from './runtime-grid-query-utils'
import { useRemoveResourceCopy } from './runtime-remove-copy'
import {
  buildVolumesGridHref,
  hasUnavailableVolumeSizes,
  measurableVolumes,
  orphanedVolumesNotice,
  unmeasuredVolumeNames,
  volumeDeviceHref,
  volumeNameBatches,
  volumeHref,
  volumeMeasurementProgress,
  volumeRef,
  volumeRemovalBlock,
  volumeRemovalBlocker
} from './runtime-volumes-section-model'
import { createVolumeColumns } from './runtime-volumes-table-parts'
import { UnavailableHostsNotice } from './unavailable-hosts-notice'
import type {
  DockerResourceRef,
  OnDockerHost,
  PlatformVolume,
  PlatformVolumesGridQuery,
  PlatformVolumesGridResult
} from '@/shared/contracts/platform'

type RemovableVolume = DockerResourceRef & { hostName: string }

const sizePollIntervalMs = 5_000

const volumeRowId = (volume: { hostId: string; name: string }) => dockerRowId(volumeRef(volume))

/** A volume to remove, with the host's name for the confirmation. */
const removableVolume = (volume: OnDockerHost<PlatformVolume>): RemovableVolume => ({
  ...volumeRef(volume),
  hostName: volume.hostName
})

/** Keeps the server-rendered grid, replaced by polled sizes until the page renders new data. */
const useLiveVolumesGrid = (volumesGrid: PlatformVolumesGridResult, gridQuery: PlatformVolumesGridQuery) => {
  const t = useTranslations('platform')
  const failureText = useFailureText()
  const [live, setLive] = useState({ source: volumesGrid, grid: volumesGrid })
  const [refreshQueued, setRefreshQueued] = useState(false)
  // The most volumes seen waiting at once in this measurement, so progress can show a share done.
  const [peak, setPeak] = useState(volumesGrid.summary.measuringCount)
  const grid = live.source === volumesGrid ? live.grid : volumesGrid
  const search = buildVolumesGridHref({ gridQuery, patch: {} }).slice(pagePath('/admin/docker/volumes').length)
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

  const measure = useAction()
  /** Measures the named volumes: the ones shown, selected or clicked, never every volume. */
  const measureSizes = async (volumeNames: string[]) => {
    if (volumeNames.length === 0) return
    // Volumes the orchestrator already accepted, so a later failed batch doesn't hide their progress.
    let volumeCount = 0
    await measure.run(
      async () => {
        for (const batch of volumeNameBatches(volumeNames)) {
          volumeCount += unwrapActionResult(await measurePlatformVolumeSizesAction(batch)).volumeCount
        }
        if (volumeCount === 0) {
          toast({ title: t('volumes.measure.nothingTitle'), description: t('volumes.measure.nothingDescription') })
          return
        }
        setRefreshQueued(true)
        toast({
          title: t('volumes.measure.measuring', { count: volumeCount }),
          description: t('volumes.measure.queuedDescription')
        })
      },
      {
        failed: error => {
          if (volumeCount > 0) setRefreshQueued(true)
          toast({
            title:
              volumeCount === 0
                ? t('volumes.measure.failed')
                : t('volumes.measure.partialFailure', { count: volumeCount }),
            ...failureText.toastFields(error),
            variant: 'danger'
          })
        }
      }
    )
  }

  const stop = useAction()
  const stopMeasuring = () =>
    stop.run(
      async () => {
        const { cancelled } = unwrapActionResult(await cancelPlatformVolumeSizeMeasurementAction())
        setRefreshQueued(true)
        toast(
          cancelled
            ? { title: t('volumes.measure.stopped'), description: t('volumes.measure.stoppedDescription') }
            : { title: t('volumes.measure.nothingToStop'), description: t('volumes.measure.nothingToStopDescription') }
        )
      },
      { failed: t('volumes.measure.stopFailed') }
    )

  return {
    grid,
    measureSizes,
    stopMeasuring,
    stopping: stop.pending,
    requesting: measure.pending,
    progress: measuring ? volumeMeasurementProgress(t, grid.summary.measuringCount, peak) : null
  }
}

export const RuntimeVolumesSection = ({
  volumesGrid,
  gridQuery
}: {
  volumesGrid: PlatformVolumesGridResult
  gridQuery: PlatformVolumesGridQuery
}) => {
  const t = useTranslations('platform')
  const tCommon = useTranslations('common.actions')
  const format = useFormatters()
  const removeResourceCopy = useRemoveResourceCopy()
  const { grid, measureSizes, stopMeasuring, stopping, requesting, progress } = useLiveVolumesGrid(
    volumesGrid,
    gridQuery
  )
  const measureBusy = requesting || progress !== null
  const rows = useMemo(() => grid.items.map(volume => ({ id: volumeRowId(volume) })), [grid.items])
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
    parseSort: sort => parsePlatformInventorySort('volumes', sort),
    buildHref: buildVolumesGridHref
  })
  const selectedVolumes = grid.items.filter(volume => selectedIds.has(volumeRowId(volume)))
  const measurableSelected = measurableVolumes(selectedVolumes).map(volume => volume.name)
  const { pendingRemove, setPendingRemove, busyId, confirmRemoval } = useRuntimeRemoval<RemovableVolume>({
    resource: 'volume',
    remove: removePlatformVolumesAction,
    deselectItems,
    refresh
  })
  const removableSelected = selectedVolumes.filter(volume => volumeRemovalBlock(volume) === null).map(removableVolume)
  const keptCount = selectedVolumes.length - removableSelected.length
  const removeBusy = busyId !== null
  // Selected volumes that stay because they are in use, shown in the confirmation.
  const [keptOnRemove, setKeptOnRemove] = useState(0)
  const askToRemove = (volumes: RemovableVolume[], kept = 0) => {
    if (volumes.length === 0) return
    setKeptOnRemove(kept)
    setPendingRemove(volumes)
  }
  const unmeasured = unmeasuredVolumeNames(grid.items)
  const measurableShown = measurableVolumes(grid.items).map(volume => volume.name)

  const ownership = query.ownership ?? 'managed'
  const showHost = grid.hosts.length > 1
  const columns = useMemo(
    () => createVolumeColumns(t, { showManaged: ownership !== 'managed', showHost }),
    [t, ownership, showHost]
  )
  const { add, activeFilters, resetFilters } = createInventoryFilters<PlatformVolumesGridQuery>(pushGridParams)
  add('host', t('filters.host'), hostFilterLabel(grid, gridQuery.host), undefined)
  add('driver', t('filters.volumes.driver'), gridQuery.driver || undefined, undefined)
  add(
    'application',
    t('filters.volumes.device'),
    gridQuery.application ? (grid.facets.applicationNames[gridQuery.application] ?? gridQuery.application) : undefined,
    undefined
  )
  add(
    'deviceStatus',
    t('filters.volumes.deviceStatus'),
    gridQuery.deviceStatus === 'removed' ? t('filters.volumes.removed') : undefined,
    'all'
  )
  const attachmentLabels = { attached: t('filters.volumes.attached'), unattached: t('filters.volumes.unattached') }
  add(
    'attachment',
    t('filters.volumes.containers'),
    gridQuery.attachment && gridQuery.attachment !== 'all' ? attachmentLabels[gridQuery.attachment] : undefined,
    'all'
  )
  const orphans = orphanedVolumesNotice(grid.summary)
  const orphanSize = orphans?.bytes ? format.bytes(orphans.bytes) : null
  const orphanSizeValues = { hasSize: String(orphanSize !== null), size: orphanSize ?? '' }
  const showingOrphans = gridQuery.deviceStatus === 'removed'
  const removeCopy = removeResourceCopy(
    'volume',
    pendingRemove?.map(volume => withHostName(grid, volume, volume.id)) ?? []
  )

  return (
    <>
      <Section
        surface='plain'
        contentClassName='gap-4'
      >
        <UnavailableHostsNotice
          resource='volumes'
          hosts={grid.unavailableHosts}
        />
        {progress ? (
          <Notice
            icon={<IconLoader2 className='size-5 motion-safe:animate-spin' />}
            title={t('volumes.measure.noticeTitle')}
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
                {tCommon('stop')}
              </Button>
            }
          >
            {progress.percent === null ? null : (
              <OperationProgress
                value={progress.percent}
                label={t('volumes.measure.progressLabel')}
                className='mt-1'
              />
            )}
          </Notice>
        ) : null}
        {unmeasured.length > 0 && !progress && !hasUnavailableVolumeSizes(grid.items) ? (
          <Notice
            title={t('volumes.measure.unmeasuredTitle', { count: unmeasured.length })}
            description={t.rich('volumes.measure.unmeasuredDescription', {
              strong: chunks => <strong className='font-medium'>{chunks}</strong>,
              link: chunks => <ResourceLink href={pagePath('/admin/system/maintenance-tasks')}>{chunks}</ResourceLink>
            })}
            actions={
              <Button
                type='button'
                variant='outline'
                disabled={measureBusy}
                onClick={() => void measureSizes(unmeasured)}
              >
                {t('volumes.measure.measureUnmeasured', { count: unmeasured.length })}
              </Button>
            }
          />
        ) : null}
        {hasUnavailableVolumeSizes(grid.items) ? (
          <Notice
            tone='warning'
            title={t('volumes.measure.unavailableTitle')}
            description={t('volumes.measure.unavailableDescription')}
          />
        ) : null}
        {orphans ? (
          <Notice
            title={t('volumes.orphans.title', { count: orphans.count })}
            description={
              showingOrphans
                ? t.rich('volumes.orphans.filteredDescription', {
                    ...orphanSizeValues,
                    strong: chunks => <strong className='font-medium'>{chunks}</strong>,
                    link: chunks => <ResourceLink href={pagePath('/admin/android/defaults')}>{chunks}</ResourceLink>
                  })
                : t('volumes.orphans.description', orphanSizeValues)
            }
            actions={
              <Button
                type='button'
                variant='outline'
                onClick={() => pushGridParams({ deviceStatus: showingOrphans ? 'all' : 'removed' })}
              >
                {showingOrphans ? t('volumes.orphans.showAll') : t('volumes.orphans.showOnly')}
              </Button>
            }
          />
        ) : null}
        <DataGridWorkspace
          search={{
            value: search,
            applied: gridQuery.q ?? '',
            scope: 'volumes',
            placeholder: t('inventory.search.volumes'),
            items: () =>
              grid.items.map(volume => ({
                key: volumeRowId(volume),
                title: volume.name,
                detail: withHostName(grid, volume, volume.applicationName ?? volume.driver),
                keywords: [volume.profile, ...volume.containers.map(container => container.name)].join(' '),
                href: volumeHref(volume)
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
            title: t('filters.volumes.title'),
            description: t('filters.volumes.description'),
            active: activeFilters,
            onReset: resetFilters
          }}
          selection={{
            count: selectedVolumes.length,
            actions: (
              <>
                <Button
                  type='button'
                  variant='ghost'
                  disabled={measureBusy || measurableSelected.length === 0}
                  onClick={() => void measureSizes(measurableSelected)}
                >
                  <IconRuler2 className='size-4' />
                  {t('volumes.measure.measureSelected')}
                </Button>
                <Button
                  type='button'
                  variant='danger-ghost'
                  disabled={removeBusy || removableSelected.length === 0}
                  title={removableSelected.length === 0 ? t('volumes.removeBlocked') : undefined}
                  onClick={() => askToRemove(removableSelected, keptCount)}
                >
                  <IconTrash className='size-4' />
                  {t('inventory.removeSelected')}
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
                disabled={measureBusy || measurableShown.length === 0}
                aria-busy={measureBusy || undefined}
                title={progress ? t('volumes.measure.inProgressHint') : t('volumes.measure.measureShownHint')}
                onClick={() => void measureSizes(measurableShown)}
              >
                {measureBusy ? (
                  <IconLoader2 className='size-4 motion-safe:animate-spin' />
                ) : (
                  <IconRuler2 className='size-4' />
                )}
                {t('volumes.measure.measureSizes')}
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
            virtualized={{
              fillPage: true,
              label: t('inventory.gridLabel.volumes'),
              resetKey: JSON.stringify(gridQuery)
            }}
            getRowId={volumeRowId}
            sorting={sorting}
            onSortingChange={onSortingChange}
            emptyState={
              <RuntimeInventoryEmptyState
                resource='volumes'
                ownership={gridQuery.ownership}
                grid={grid}
                host={gridQuery.host}
                onShowAll={() => pushGridParams({ ownership: 'all' })}
                onShowAllHosts={() => pushGridParams({ host: undefined })}
              />
            }
            selection={{
              selectAllLimit: 1000,
              selectedIds,
              onSelectedIdsChange: setSelectedIds
            }}
            rowContextMenu={row => {
              const deviceHref = volumeDeviceHref(row.original)
              const hasBulkSelection = selectedIds.has(volumeRowId(row.original)) && selectedVolumes.length > 1
              return (
                <>
                  {hasBulkSelection ? (
                    <>
                      <ContextMenuItem
                        disabled={measureBusy || measurableSelected.length === 0}
                        onSelect={() => void measureSizes(measurableSelected)}
                      >
                        <IconRuler2 className='size-4' />
                        {t('volumes.measure.measureSelectedCount', { count: measurableSelected.length })}
                      </ContextMenuItem>
                      <ContextMenuItem
                        variant='danger'
                        disabled={removeBusy || removableSelected.length === 0}
                        onSelect={() => askToRemove(removableSelected, keptCount)}
                      >
                        <IconTrash className='size-4' />
                        {t('inventory.removeSelectedCount', { count: removableSelected.length })}
                      </ContextMenuItem>
                      <ContextMenuSeparator />
                    </>
                  ) : null}
                  <ContextMenuItem asChild>
                    <Link href={volumeHref(row.original)}>
                      <IconEye className='size-4' />
                      {t('inventory.details')}
                    </Link>
                  </ContextMenuItem>
                  {deviceHref ? (
                    <ContextMenuItem asChild>
                      <Link href={deviceHref}>
                        <IconDeviceMobile className='size-4' />
                        {t('volumes.openDevice')}
                      </Link>
                    </ContextMenuItem>
                  ) : null}
                  {isLocalDockerHost(row.original.hostId) ? (
                    <ContextMenuItem
                      disabled={measureBusy}
                      onSelect={() => void measureSizes([row.original.name])}
                    >
                      <IconRuler2 className='size-4' />
                      {t('volumes.measure.measureSize')}
                    </ContextMenuItem>
                  ) : null}
                  <ContextMenuSeparator />
                  <ContextMenuItem
                    variant='danger'
                    disabled={removeBusy}
                    disabledReason={volumeRemovalBlocker(t, row.original)}
                    onSelect={() => askToRemove([removableVolume(row.original)])}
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
        description={t('volumes.removeDescription', { count: pendingRemove?.length ?? 0, kept: keptOnRemove })}
        confirmLabel={removeCopy.confirmLabel}
        pendingLabel={t('inventory.removing')}
        pending={removeBusy}
        onOpenChange={open => {
          if (!open) setPendingRemove(null)
        }}
        onConfirm={() => void confirmRemoval()}
      />
    </>
  )
}
