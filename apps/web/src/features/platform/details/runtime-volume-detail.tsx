'use client'

import { useState, type ReactNode } from 'react'
import { IconLoader2, IconRuler2, IconTrash } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { Notice } from '@/components/ui/notice'
import { Skeleton } from '@/components/ui/skeleton'
import {
  volumeDeviceHref,
  volumeRemovalBlocker,
  volumeSizeSummary
} from '@/features/platform/components/runtime-volumes-section-model'
import { RelatedContainersGrid } from '@/features/platform/details/related-containers-grid'
import { toast } from '@/hooks/use-toast'
import { useVisibilityAwareInterval } from '@/hooks/use-visibility-aware-interval'
import { failureToastFields } from '@/lib/error-utils'
import {
  measurePlatformVolumeSizesAction,
  removePlatformVolumeAction
} from '@/server/orchestrator/platform/volume-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { platformResourceViewHref, type PlatformResourceView } from '@/shared/model/platform/platform-resource-view'
import { DataGridTime } from '@/shared/ui/data-grid/data-grid-cells'
import { DetailFields } from '@/shared/ui/detail-fields'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent } from '@/shared/ui/page/page-layout'
import { PlatformDetailPanel } from '@/shared/ui/platform/platform-detail-panel'
import { formatPlatformDate } from '@/shared/ui/platform/platform-detail-parts'
import { PlatformLabelsSection } from '@/shared/ui/platform/platform-labels-section'
import { ResourceLink } from '@/shared/ui/resource-link'
import { StateView } from '@/shared/ui/state-view'
import { DockerInspectView } from './inspect/docker-inspect-view'
import { InspectTabLink } from './inspect-tab-link'
import { PlatformResourceViewNavigation } from './platform-resource-view-navigation'
import type { PlatformVolume, PlatformVolumeDetails } from '@/shared/contracts/platform'

const sizePollIntervalMs = 5_000

const countLabel = (count: number, singular: string) => `${count} ${count === 1 ? singular : `${singular}s`}`

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The fields of Docker's volume inspect output the overview shows. */
export const readVolumeInspect = (inspect: unknown) => {
  const record = isRecord(inspect) ? inspect : {}
  const options = isRecord(record.Options) ? record.Options : {}
  return {
    mountpoint: typeof record.Mountpoint === 'string' && record.Mountpoint ? record.Mountpoint : null,
    options: Object.fromEntries(
      Object.entries(options).flatMap(([key, value]) => (typeof value === 'string' ? [[key, value]] : []))
    )
  }
}

/** Starts a measurement of this volume and refreshes the page until it finishes. */
const useVolumeMeasurement = (volume: PlatformVolume) => {
  const router = useRouter()
  const [requesting, setRequesting] = useState(false)
  const [requested, setRequested] = useState(false)
  const measuring = volume.size.state === 'measuring'

  useVisibilityAwareInterval({
    enabled: measuring || requested,
    immediate: requested,
    intervalMs: sizePollIntervalMs,
    task: () => {
      setRequested(false)
      router.refresh()
    }
  })

  const measure = async () => {
    setRequesting(true)
    try {
      const { volumeCount } = unwrapActionResult(await measurePlatformVolumeSizesAction([volume.name]))
      if (volumeCount === 0) {
        toast({ title: 'Volume not found', description: 'Docker no longer has this volume.', variant: 'danger' })
        return
      }
      setRequested(true)
    } catch (error) {
      toast({ title: 'Could not measure the size', ...failureToastFields(error), variant: 'danger' })
    } finally {
      setRequesting(false)
    }
  }

  return { measure, busy: requesting || requested || measuring, measuring: measuring || requested }
}

const VolumeSizePanel = ({ volume }: { volume: PlatformVolume }) => {
  const { measure, busy, measuring } = useVolumeMeasurement(volume)
  const { value, status, measuredAt, failureReason } = volumeSizeSummary(volume.size)
  const failed = status === 'failed'
  let summary = value ?? 'Not measured'
  if (measuring) summary = 'Measuring…'
  else if (failed) summary = "Couldn't measure"

  return (
    <PlatformDetailPanel
      title='Size'
      summary={summary}
      actions={
        <Button
          type='button'
          variant='outline'
          disabled={busy || volume.size.state === 'unavailable'}
          aria-busy={busy || undefined}
          onClick={() => void measure()}
        >
          {busy ? <IconLoader2 className='size-4 motion-safe:animate-spin' /> : <IconRuler2 className='size-4' />}
          {value === null ? 'Measure' : 'Measure again'}
        </Button>
      }
    >
      {measuring ? (
        <Notice
          icon={<IconLoader2 className='size-5 motion-safe:animate-spin' />}
          title='Measuring this volume'
          description='The size fills in here when the measurement finishes. A volume with many files can take minutes, and you can leave this page.'
          live='polite'
        />
      ) : null}
      {!measuring && failed ? (
        <Notice
          tone='warning'
          title="Couldn't measure this volume"
          description={`${failureReason ?? 'The size helper could not read this volume.'} Check that its storage is available, then choose Measure again.`}
          live='polite'
        />
      ) : null}
      {!measuring && status === 'unavailable' ? (
        <Notice
          tone='warning'
          title='Volume sizes are unavailable'
          description='Sizes are measured by a helper container, and this orchestrator has no image for it. Run the orchestrator in its container, or set BACKUP_HELPER_IMAGE to an image with du and restart it.'
        />
      ) : null}
      {!measuring && status === 'unmeasured' ? (
        <p className='text-sm text-foreground-muted'>
          Not measured yet. Measuring reads every file in the volume, so Rebroid does it only when you ask. Choose
          Measure, or schedule <strong className='font-medium'>Measure Docker volume sizes</strong> in{' '}
          <ResourceLink href='/platform/scheduler'>Maintenance tasks</ResourceLink>.
        </p>
      ) : null}
      {value === null ? null : (
        <DetailFields
          fields={[
            { label: failed ? 'Last measured size' : 'Size', value },
            {
              label: 'Measured',
              value: (
                <DataGridTime
                  value={measuredAt}
                  emptyLabel='Not measured'
                />
              )
            }
          ]}
        />
      )}
    </PlatformDetailPanel>
  )
}

/** Removes the volume after confirmation, or says why it can't be removed. */
const RemoveVolumeAction = ({ volume }: { volume: PlatformVolume }) => {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [removing, setRemoving] = useState(false)
  const blocker = volumeRemovalBlocker(volume)

  const remove = async () => {
    if (removing) return
    setRemoving(true)
    try {
      unwrapActionResult(await removePlatformVolumeAction(volume.name))
    } catch (error) {
      toast({ title: 'Could not remove volume', ...failureToastFields(error), variant: 'danger' })
      setRemoving(false)
      return
    }
    // Stays removing while the page navigates away, so the volume can't be removed twice.
    setOpen(false)
    toast({ title: 'Volume removed', variant: 'success' })
    router.push('/runtime/volumes')
  }

  return (
    <span className='inline-flex flex-wrap items-center justify-end gap-x-3 gap-y-1'>
      {blocker ? (
        <span
          id='volume-remove-blocked'
          className='text-xs text-foreground-muted'
        >
          Can&apos;t remove: {blocker}
        </span>
      ) : null}
      <Button
        type='button'
        variant='danger'
        aria-describedby={blocker ? 'volume-remove-blocked' : undefined}
        disabled={removing || blocker !== null}
        onClick={() => setOpen(true)}
      >
        <IconTrash className='size-4' />
        Remove
      </Button>
      <ConfirmMutationDialog
        open={open}
        title={`Remove “${volume.name}”?`}
        description="Its data is deleted from Docker and can't be recovered, except from a backup."
        confirmLabel='Remove volume'
        pending={removing}
        pendingLabel='Removing…'
        onConfirm={() => void remove()}
        onOpenChange={setOpen}
      />
    </span>
  )
}

const deviceField = (volume: PlatformVolume): { label: string; value: ReactNode }[] => {
  if (!volume.applicationId) return []
  const href = volumeDeviceHref(volume)
  const name = volume.applicationName || volume.applicationId
  return [
    {
      label: 'Device',
      value: href ? (
        <ResourceLink href={href}>{name}</ResourceLink>
      ) : (
        <span className='text-warning'>Removed device · data kept</span>
      )
    },
    { label: 'Profile', value: volume.profile ? volume.profile : 'Default profile' }
  ]
}

const VolumeOverview = ({ details }: { details: PlatformVolumeDetails }) => {
  const { volume, relatedContainers } = details
  const inspect = readVolumeInspect(details.inspect)
  const optionCount = Object.keys(inspect.options).length

  return (
    <>
      <PlatformDetailPanel
        title='Volume'
        summary={`${volume.driver} · ${volume.scope}`}
      >
        <DetailFields
          fields={[
            { label: 'Volume name', value: volume.name, copyValue: volume.name, fullWidth: true },
            { label: 'Driver', value: volume.driver },
            { label: 'Scope', value: volume.scope },
            ...deviceField(volume),
            { label: 'Created', value: formatPlatformDate(volume.createdAt) },
            {
              label: 'Mountpoint',
              value: inspect.mountpoint ?? 'Not reported',
              copyValue: inspect.mountpoint ?? undefined,
              code: inspect.mountpoint !== null,
              fullWidth: true
            }
          ]}
        />
      </PlatformDetailPanel>

      <VolumeSizePanel volume={volume} />

      <PlatformDetailPanel
        title='Mounted by'
        summary={countLabel(relatedContainers.length, 'container')}
      >
        {relatedContainers.length ? (
          <RelatedContainersGrid
            containers={relatedContainers}
            relation='application'
          />
        ) : (
          <StateView
            kind='empty'
            artwork='inventory'
            title='No container mounts this volume.'
          />
        )}
      </PlatformDetailPanel>

      {optionCount ? (
        <PlatformDetailPanel
          title='Driver options'
          phoneOpen={false}
          summary={countLabel(optionCount, 'option')}
        >
          <DetailFields
            fields={Object.entries(inspect.options).map(([label, value]) => ({
              label,
              value,
              copyValue: value,
              code: true
            }))}
          />
        </PlatformDetailPanel>
      ) : null}

      <PlatformLabelsSection
        labels={volume.labels}
        resource='volume'
      />
      <InspectTabLink href={platformResourceViewHref(volumePath(volume.name), 'inspect')} />
    </>
  )
}

const volumePath = (name: string) => `/runtime/volumes/${encodeURIComponent(name)}`

const VolumeOverviewLoading = () => (
  <>
    {['Volume', 'Size', 'Mounted by'].map(title => (
      <PlatformDetailPanel
        key={title}
        title={title}
      >
        <DetailFields
          loading
          fields={Array.from({ length: 4 }, (_, index) => ({ label: `Field ${index}`, value: null }))}
        />
      </PlatformDetailPanel>
    ))}
  </>
)

export const RuntimeVolumePageContent = ({
  details,
  view = 'overview',
  loading = false
}: {
  details?: PlatformVolumeDetails
  view?: PlatformResourceView
  loading?: boolean
}) => {
  const volume = details?.volume
  return (
    <>
      <PageHeader
        section={{ label: 'Docker' }}
        breadcrumbLabel={volume ? undefined : 'Volume'}
        trail={[{ label: 'Volumes', href: '/runtime/volumes' }]}
        title={volume?.name ?? <Skeleton className='h-9 w-64 max-w-full max-sm:h-7' />}
        actions={volume && !loading ? <RemoveVolumeAction volume={volume} /> : undefined}
        badges={
          <>
            {loading ? <Skeleton className='h-5 w-16' /> : null}
            {volume?.managed ? <Badge variant='success'>managed</Badge> : null}
            {volume?.orphaned ? <Badge variant='warning'>removed device</Badge> : null}
            {volume ? <Badge variant='neutral'>{volume.driver}</Badge> : null}
          </>
        }
        meta={
          volume ? (
            <span className='inline-flex flex-wrap gap-x-2'>
              <span>{volumeSizeSummary(volume.size).value ?? 'Size not measured'}</span>
              <span>· {countLabel(volume.containers.length, 'container')} mounting it</span>
            </span>
          ) : undefined
        }
      />
      <PageContent>
        <PlatformResourceViewNavigation
          label='Volume sections'
          path={volume ? volumePath(volume.name) : undefined}
          view={view}
        />
        {view === 'inspect' ? (
          <DockerInspectView
            resource='volume'
            value={details?.inspect ?? null}
            loading={loading || !details}
          />
        ) : null}
        {view === 'overview' && details && !loading ? <VolumeOverview details={details} /> : null}
        {view === 'overview' && (loading || !details) ? <VolumeOverviewLoading /> : null}
      </PageContent>
    </>
  )
}
