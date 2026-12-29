'use client'

import { useMemo, useState } from 'react'
import { IconDeviceMobile, IconEye, IconLoader2, IconPlayerStop, IconRuler2, IconTrash } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { Notice } from '@/components/ui/notice'
import { OperationProgress } from '@/components/ui/operation-progress'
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
import { dockerRowId, isLocalDockerHost } from '@/shared/model/platform/docker-host'
import { pagePath } from '@/shared/navigation/path'
import { ResourceLink } from '@/shared/ui/resource-link'
import { useRuntimeInventory } from '../hooks/use-runtime-inventory'
import { useRuntimeRemoval } from '../hooks/use-runtime-removal'
import { RuntimeVolumeFilters } from './runtime-grid-filter-controls'
import { RuntimeInventoryGrid } from './runtime-inventory-grid'
import { RuntimeRemovalDialog } from './runtime-removal-dialog'
import { RuntimeVolumeDetails } from './runtime-resource-details'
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
import type { InventoryList } from '../hooks/use-inventory-page'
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

export const RuntimeVolumesSection = (list: InventoryList<PlatformVolumesGridResult, PlatformVolumesGridQuery>) => {
  const { gridQuery } = list
  const t = useTranslations('platform')
  const tCommon = useTranslations('common.actions')
  const format = useFormatters()
  const { grid, measureSizes, stopMeasuring, stopping, requesting, progress } = useLiveVolumesGrid(list.grid, gridQuery)
  const measureBusy = requesting || progress !== null || Boolean(list.outdated)
  const attachmentLabels = { attached: t('filters.volumes.attached'), unattached: t('filters.volumes.unattached') }
  const inventory = useRuntimeInventory({
    ...list,
    grid,
    resource: 'volumes',
    filters: [
      { id: 'driver', label: t('filters.volumes.driver'), value: gridQuery.driver || undefined },
      {
        id: 'application',
        label: t('filters.volumes.device'),
        value: gridQuery.application
          ? (grid.facets.applicationNames[gridQuery.application] ?? gridQuery.application)
          : undefined
      },
      {
        id: 'deviceStatus',
        label: t('filters.volumes.deviceStatus'),
        value: gridQuery.deviceStatus === 'removed' ? t('filters.volumes.removed') : undefined,
        reset: 'all'
      },
      {
        id: 'attachment',
        label: t('filters.volumes.containers'),
        value:
          gridQuery.attachment && gridQuery.attachment !== 'all' ? attachmentLabels[gridQuery.attachment] : undefined,
        reset: 'all'
      }
    ],
    buildHref: buildVolumesGridHref,
    rowId: volumeRowId
  })
  const { selected: selectedVolumes, ownership, showHost, pushGridParams } = inventory
  const measurableSelected = measurableVolumes(selectedVolumes).map(volume => volume.name)
  const removal = useRuntimeRemoval<RemovableVolume>({
    resource: 'volume',
    remove: removePlatformVolumesAction,
    deselectItems: inventory.deselectItems,
    refresh: inventory.refresh
  })
  const { pendingRemove, setPendingRemove, busyId } = removal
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

  const columns = useMemo(
    () => createVolumeColumns(t, { showManaged: ownership !== 'managed', showHost }),
    [t, ownership, showHost]
  )
  const orphans = orphanedVolumesNotice(grid.summary)
  const orphanSize = orphans?.bytes ? format.bytes(orphans.bytes) : null
  const orphanSizeValues = { hasSize: String(orphanSize !== null), size: orphanSize ?? '' }
  const showingOrphans = gridQuery.deviceStatus === 'removed'

  return (
    <>
      <RuntimeInventoryGrid
        inventory={inventory}
        columns={columns}
        filters={
          <RuntimeVolumeFilters
            page={grid}
            query={inventory.query}
            onUpdate={pushGridParams}
          />
        }
        describe={volume => ({
          title: volume.name,
          detail: volume.applicationName ?? volume.driver,
          keywords: [volume.profile, ...volume.containers.map(container => container.name)].join(' '),
          href: volumeHref(volume)
        })}
        details={volume => <RuntimeVolumeDetails volume={volume} />}
        bulkActions={[
          {
            id: 'measure',
            icon: IconRuler2,
            label: t('volumes.measure.measureSelected'),
            menuLabel: t('volumes.measure.measureSelectedCount', { count: measurableSelected.length }),
            disabled: measureBusy || measurableSelected.length === 0,
            onSelect: () => void measureSizes(measurableSelected)
          },
          {
            id: 'remove',
            icon: IconTrash,
            label: t('inventory.removeSelected'),
            menuLabel: t('inventory.removeSelectedCount', { count: removableSelected.length }),
            tone: 'danger',
            disabled: removeBusy,
            disabledReason: removableSelected.length === 0 ? t('volumes.removeBlocked') : null,
            onSelect: () => askToRemove(removableSelected, keptCount)
          }
        ]}
        selectAllLimit={1000}
        actions={
          <Button
            type='button'
            variant='secondary'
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
        }
        rowContextMenu={row => {
          const deviceHref = volumeDeviceHref(row.original)
          return (
            <>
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
      >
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
      </RuntimeInventoryGrid>
      <RuntimeRemovalDialog
        resource='volume'
        removal={removal}
        grid={grid}
        nameOf={volume => volume.id}
        description={t('volumes.removeDescription', { count: pendingRemove?.length ?? 0, kept: keptOnRemove })}
      />
    </>
  )
}
