'use client'

import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { IconLoader2, IconRuler2, IconTrash } from '@tabler/icons-react'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { Hint } from '@/components/ui/hint'
import { Skeleton } from '@/components/ui/skeleton'
import {
  volumeDeviceHref,
  volumeHref,
  volumeRef,
  volumeRemovalBlocker,
  volumeSizeSummary
} from '@/features/platform/components/runtime-volumes-section-model'
import { PlatformLabelsSection } from '@/features/platform/details/platform-labels-section'
import { RelatedContainersGrid } from '@/features/platform/details/related-containers-grid'
import { useAction } from '@/hooks/use-action'
import { useFailureText } from '@/hooks/use-failure-text'
import { useRouteSection } from '@/hooks/use-route-section'
import { useStreamed } from '@/hooks/use-streamed'
import { toast } from '@/hooks/use-toast'
import { useVisibilityAwareInterval } from '@/hooks/use-visibility-aware-interval'
import { useFormatters } from '@/lib/use-formatters'
import {
  measurePlatformVolumeSizesAction,
  removePlatformVolumeAction
} from '@/server/orchestrator/platform/volume-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { isLocalDockerHost } from '@/shared/model/platform/docker-host'
import {
  platformResourceViewHref,
  platformResourceViewPage,
  volumeResourceSections,
  type VolumeResourceView
} from '@/shared/model/platform/platform-resource-view'
import { forgetDockerList } from '@/shared/model/platform/seen-docker-lists'
import { pagePath } from '@/shared/navigation/path'
import { DataGridTime } from '@/shared/ui/data-grid/data-grid-cells'
import { HostName } from '@/shared/ui/host-name'
import { OverviewFacts, OverviewFactsLoading } from '@/shared/ui/overview-facts'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent } from '@/shared/ui/page/page-layout'
import { PageTitleSkeleton } from '@/shared/ui/page/page-title-skeleton'
import { PlatformDetailPanel, PlatformDetailPanelsLoading } from '@/shared/ui/platform/platform-detail-panel'
import { ResourceLink } from '@/shared/ui/resource-link'
import { ResourceTile } from '@/shared/ui/resource-tile/resource-tile'
import { DockerInspectView } from './inspect/docker-inspect-view'
import { InspectTabLink } from './inspect-tab-link'
import { PlatformResourceViewNavigation } from './platform-resource-view-navigation'
import { DriverOptionsPanel } from './variables-panel'
import type { OnDockerHost, PlatformVolume, PlatformVolumeDetails } from '@/shared/contracts/platform'
import type { Streamed } from '@/shared/model/streamed'
import type { DetailField } from '@/shared/ui/detail-fields'
import type { Route } from 'next'

type VolumeOnHost = PlatformVolumeDetails & { hostId: string }

const sizePollIntervalMs = 5_000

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
  const t = useTranslations('platformDetails.volume.size')
  const router = useRouter()
  const { run, pending: requesting } = useAction()
  const [requested, setRequested] = useState(false)
  const measuring = volume.size.state === 'measuring'
  const { locale } = useFormatters()
  // Whether this page started the measurement, so that it says when it is done.
  const startedHere = useRef(false)

  const announce = useEffectEvent((size: PlatformVolume['size']) => {
    if (!startedHere.current || size.state === 'measuring') return
    startedHere.current = false
    const { value, failureReason } = volumeSizeSummary(size, locale)
    if (size.state === 'measured')
      toast({ title: t('measuredTitle'), description: value ?? undefined, variant: 'success' })
    if (size.state === 'failed')
      toast({ title: t('failedTitle'), description: failureReason ?? t('failedReasonFallback'), variant: 'danger' })
  })
  useEffect(() => announce(volume.size), [volume.size])

  useVisibilityAwareInterval({
    enabled: measuring || requested,
    immediate: requested,
    intervalMs: sizePollIntervalMs,
    task: () => {
      setRequested(false)
      router.refresh()
    }
  })

  const measure = () =>
    run(
      async () => {
        const { volumeCount } = unwrapActionResult(await measurePlatformVolumeSizesAction([volume.name]))
        if (volumeCount === 0) {
          toast({ title: t('notFound'), description: t('notFoundDescription'), variant: 'danger' })
          return
        }
        startedHere.current = true
        setRequested(true)
      },
      { failed: t('measureError') }
    )

  return { measure, busy: requesting || requested || measuring, measuring: measuring || requested }
}

const MeasureButton = ({
  measured,
  busy,
  disabled,
  onMeasure
}: {
  measured: boolean
  busy: boolean
  disabled: boolean
  onMeasure: () => void
}) => {
  const t = useTranslations('platformDetails.volume.size')
  return (
    <Button
      type='button'
      variant='outline'
      disabled={busy || disabled}
      aria-busy={busy || undefined}
      onClick={onMeasure}
    >
      {busy ? <IconLoader2 className='size-4 motion-safe:animate-spin' /> : <IconRuler2 className='size-4' />}
      {measured ? t('measureAgain') : t('measure')}
    </Button>
  )
}

/** Why there is no size, or no new one. */
const VolumeSizeNotice = ({ size, measuring }: { size: PlatformVolume['size']; measuring: boolean }) => {
  const t = useTranslations('platformDetails.volume.size')
  const { status, failureReason } = volumeSizeSummary(size)
  if (measuring)
    return (
      <p
        role='status'
        className='text-sm text-foreground-muted'
      >
        {t('measuringDescription')}
      </p>
    )
  if (status === 'failed')
    return (
      <Hint
        live
        tone='warning'
        title={t('failedTitle')}
      >
        {t('failedDescription', { reason: failureReason ?? t('failedReasonFallback') })}
      </Hint>
    )
  if (status === 'unavailable')
    return (
      <Hint
        live
        title={t('unavailableTitle')}
      >
        {t('unavailableDescription')}
      </Hint>
    )
  if (status !== 'unmeasured') return null
  return (
    <p className='text-sm text-foreground-muted'>
      {t.rich('unmeasured', {
        task: chunks => <strong className='font-medium'>{chunks}</strong>,
        link: chunks => <ResourceLink href={pagePath('/admin/system/maintenance-tasks')}>{chunks}</ResourceLink>
      })}
    </p>
  )
}

const useSizeFields = ({ size }: PlatformVolume, measuring: boolean): DetailField[] => {
  const t = useTranslations('platformDetails.volume.size')
  const { locale } = useFormatters()
  const { value, status, measuredAt } = volumeSizeSummary(size, locale)
  if (value === null) return [{ label: t('title'), value: measuring ? t('measuring') : t('notMeasured') }]
  return [
    { label: status === 'failed' ? t('lastMeasured') : t('title'), value },
    {
      label: t('measured'),
      value: (
        <DataGridTime
          value={measuredAt}
          emptyLabel={t('notMeasured')}
        />
      )
    }
  ]
}

/** Removes the volume after confirmation, or says why it can't be removed. */
const RemoveVolumeAction = ({ hostId, volume }: { hostId: string; volume: PlatformVolume }) => {
  const t = useTranslations('platformDetails')
  const failureText = useFailureText()
  const client = useQueryClient()
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [removing, setRemoving] = useState(false)
  const tPlatform = useTranslations('platform')
  const blocker = volumeRemovalBlocker(tPlatform, volume)

  const remove = async () => {
    if (removing) return
    setRemoving(true)
    try {
      unwrapActionResult(await removePlatformVolumeAction(volumeRef({ hostId, name: volume.name })))
    } catch (error) {
      toast({ title: t('volume.removeError'), ...failureText.toastFields(error), variant: 'danger' })
      setRemoving(false)
      return
    }
    // Stays removing while the page navigates away, so the volume can't be removed twice.
    setOpen(false)
    toast({ title: t('volume.removed'), variant: 'success' })
    forgetDockerList(client, 'volumes')
    router.push(pagePath('/admin/docker/volumes'))
  }

  return (
    <span className='inline-flex flex-wrap items-center justify-end gap-x-3 gap-y-1'>
      {blocker ? (
        <span
          id='volume-remove-blocked'
          className='text-xs text-foreground-muted'
        >
          {t('volume.removeBlocked', { reason: blocker })}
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
        {t('resource.remove')}
      </Button>
      <ConfirmMutationDialog
        open={open}
        title={t('resource.removeTitle', { name: volume.name })}
        confirmLabel={t('volume.removeConfirm')}
        description={t('volume.removeDescription')}
        pending={removing}
        pendingLabel={t('resource.removing')}
        onConfirm={() => void remove()}
        onOpenChange={setOpen}
      />
    </span>
  )
}

const useVolumeFacts = ({ volume, inspect }: VolumeOnHost): DetailField[] => {
  const t = useTranslations('platformDetails')
  const formatters = useFormatters()
  const { mountpoint } = readVolumeInspect(inspect)
  const href = volumeDeviceHref(volume)
  return [
    ...(volume.applicationId
      ? [
          {
            label: t('fields.device'),
            value: href ? (
              <ResourceLink href={href}>{volume.applicationName || volume.applicationId}</ResourceLink>
            ) : (
              <span className='text-warning'>{t('volume.removedDevice')}</span>
            )
          },
          { label: t('volume.profile'), value: volume.profile || t('volume.defaultProfile') }
        ]
      : []),
    { label: t('fields.created'), value: formatters.dateTime(volume.createdAt) },
    // Every ordinary volume is local.
    ...(volume.scope === 'local' ? [] : [{ label: t('network.scope'), value: volume.scope }]),
    {
      label: t('volume.mountpoint'),
      value: mountpoint ?? t('volume.notReported'),
      copyValue: mountpoint ?? undefined,
      code: mountpoint !== null,
      fullWidth: true
    }
  ]
}

const LocalVolumeFacts = ({ details }: { details: VolumeOnHost }) => {
  const t = useTranslations('platformDetails.resource')
  const { volume } = details
  const { measure, busy, measuring } = useVolumeMeasurement(volume)
  const sizeFields = useSizeFields(volume, measuring)
  const fields = useVolumeFacts(details)
  return (
    <PlatformDetailPanel
      title={t('details')}
      actions={
        <MeasureButton
          measured={volume.size.bytes !== null}
          busy={busy}
          disabled={volume.size.state === 'unavailable'}
          onMeasure={() => void measure()}
        />
      }
    >
      <VolumeSizeNotice
        size={volume.size}
        measuring={measuring}
      />
      <OverviewFacts
        label={t('details')}
        fields={[...sizeFields, ...fields]}
      />
    </PlatformDetailPanel>
  )
}

/** Only Rebroid's own host measures its volumes. */
const RemoteVolumeFacts = ({ details }: { details: VolumeOnHost }) => {
  const t = useTranslations('platformDetails')
  const fields = useVolumeFacts(details)
  return (
    <PlatformDetailPanel title={t('resource.details')}>
      <OverviewFacts
        label={t('resource.details')}
        fields={[...fields, { label: t('volume.size.title'), value: t('volume.size.localOnly'), fullWidth: true }]}
      />
    </PlatformDetailPanel>
  )
}

const VolumeOverview = ({ details }: { details: VolumeOnHost }) => {
  const t = useTranslations('platformDetails')
  const { hostId, volume, relatedContainers } = details
  const inspect = readVolumeInspect(details.inspect)

  return (
    <>
      {isLocalDockerHost(hostId) ? <LocalVolumeFacts details={details} /> : <RemoteVolumeFacts details={details} />}

      <PlatformDetailPanel
        title={t('volume.mountedBy')}
        summary={t('containerCount', { count: relatedContainers.length })}
      >
        {relatedContainers.length ? (
          <RelatedContainersGrid
            hostId={hostId}
            containers={relatedContainers}
            relation='application'
          />
        ) : (
          <p className='text-sm text-foreground-muted'>
            {t('volume.noContainers')}
            {volumeDeviceHref(volume) ? ` ${t('volume.deviceRemounts')}` : null}
          </p>
        )}
      </PlatformDetailPanel>

      <DriverOptionsPanel options={inspect.options} />
      {Object.keys(volume.labels).length ? (
        <PlatformLabelsSection
          labels={volume.labels}
          resource='volume'
        />
      ) : null}
      <InspectTabLink href={platformResourceViewHref(volumeHref({ hostId, name: volume.name }), 'inspect')} />
    </>
  )
}

const VolumeOverviewLoading = () => {
  const t = useTranslations('platformDetails')
  return (
    <>
      <PlatformDetailPanel title={t('resource.details')}>
        <OverviewFactsLoading fields={5} />
      </PlatformDetailPanel>
      <PlatformDetailPanelsLoading titles={[t('volume.mountedBy')]} />
    </>
  )
}

/** The volume's page. It shows the section the address names and stays mounted while that changes. */
export const RuntimeVolumeDetail = ({
  details,
  hostName
}: {
  details: VolumeOnHost
  hostName?: Streamed<string | null>
}) => (
  <RuntimeVolumePageContent
    details={details}
    hostName={useStreamed(hostName).data}
    view={useRouteSection(volumeResourceSections)}
  />
)

export const RuntimeVolumePageContent = ({
  details,
  known,
  name = details?.volume.name,
  path = details && volumeHref({ hostId: details.hostId, name: details.volume.name }),
  hostName = null,
  view = 'overview',
  loading = false
}: {
  details?: VolumeOnHost
  /** The volume as a list showed it, for the heading while the details load. */
  known?: OnDockerHost<PlatformVolume>
  /** The name in the address, which is there before the details. */
  name?: string
  /** The page of the volume, which its sections are links to. */
  path?: Route
  /** Named only when there is more than one Docker host. */
  hostName?: string | null
  view?: VolumeResourceView
  loading?: boolean
}) => {
  const t = useTranslations('platformDetails')
  const volume = details?.volume ?? known
  const hostId = details?.hostId ?? known?.hostId
  return (
    <>
      <PageHeader
        page={platformResourceViewPage('/admin/docker/volumes/[hostId]/[name]', view)}
        title={name ?? <PageTitleSkeleton />}
        leading={
          <ResourceTile
            type='volume'
            size='page'
          />
        }
        resource={name && hostName ? `${name} · ${hostName}` : undefined}
        actions={
          details && !loading ? (
            <RemoveVolumeAction
              hostId={details.hostId}
              volume={details.volume}
            />
          ) : (
            <Button
              type='button'
              variant='danger'
              disabled
            >
              <IconTrash className='size-4' />
              {t('resource.remove')}
            </Button>
          )
        }
        badges={
          <>
            {loading && !volume ? <Skeleton className='h-5 w-16' /> : null}
            {volume?.managed ? <Badge variant='success'>{t('volume.badges.managed')}</Badge> : null}
            {volume?.orphaned ? <Badge variant='warning'>{t('volume.badges.removedDevice')}</Badge> : null}
            {volume ? <Badge variant='neutral'>{volume.driver}</Badge> : null}
          </>
        }
        meta={
          volume ? (
            <span className='inline-flex flex-wrap gap-x-2'>
              {hostId && hostName ? (
                <HostName
                  hostId={hostId}
                  name={hostName}
                  linked
                />
              ) : null}
              <span>{t('volume.mountingCount', { count: volume.containers.length })}</span>
            </span>
          ) : undefined
        }
      />
      <PageContent>
        <PlatformResourceViewNavigation
          resource='volume'
          path={path}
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
