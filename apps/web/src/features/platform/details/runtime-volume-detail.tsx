'use client'

import { useState, type ReactNode } from 'react'
import { IconLoader2, IconRuler2, IconTrash } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { Notice } from '@/components/ui/notice'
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
  type PlatformResourceView
} from '@/shared/model/platform/platform-resource-view'
import { pagePath } from '@/shared/navigation/path'
import { DataGridTime } from '@/shared/ui/data-grid/data-grid-cells'
import { DetailFields } from '@/shared/ui/detail-fields'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent } from '@/shared/ui/page/page-layout'
import { PageTitleSkeleton } from '@/shared/ui/page/page-title-skeleton'
import { PlatformDetailPanel, PlatformDetailPanelsLoading } from '@/shared/ui/platform/platform-detail-panel'
import { ResourceLink } from '@/shared/ui/resource-link'
import { StateView } from '@/shared/ui/state-view'
import { DockerInspectView } from './inspect/docker-inspect-view'
import { InspectTabLink } from './inspect-tab-link'
import { PlatformResourceViewNavigation } from './platform-resource-view-navigation'
import type { PlatformVolume, PlatformVolumeDetails } from '@/shared/contracts/platform'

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
        setRequested(true)
      },
      { failed: t('measureError') }
    )

  return { measure, busy: requesting || requested || measuring, measuring: measuring || requested }
}

const VolumeSizePanel = ({ volume }: { volume: PlatformVolume }) => {
  const t = useTranslations('platformDetails.volume.size')
  const { locale } = useFormatters()
  const { measure, busy, measuring } = useVolumeMeasurement(volume)
  const { value, status, measuredAt, failureReason } = volumeSizeSummary(volume.size, locale)
  const failed = status === 'failed'
  let summary = value ?? t('notMeasured')
  if (measuring) summary = t('measuring')
  else if (failed) summary = t('failedSummary')

  return (
    <PlatformDetailPanel
      title={t('title')}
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
          {value === null ? t('measure') : t('measureAgain')}
        </Button>
      }
    >
      {measuring ? (
        <Notice
          icon={<IconLoader2 className='size-5 motion-safe:animate-spin' />}
          title={t('measuringTitle')}
          description={t('measuringDescription')}
          live='polite'
        />
      ) : null}
      {!measuring && failed ? (
        <Notice
          tone='warning'
          title={t('failedTitle')}
          description={t('failedDescription', { reason: failureReason ?? t('failedReasonFallback') })}
          live='polite'
        />
      ) : null}
      {!measuring && status === 'unavailable' ? (
        <Notice
          tone='warning'
          title={t('unavailableTitle')}
          description={t('unavailableDescription')}
        />
      ) : null}
      {!measuring && status === 'unmeasured' ? (
        <p className='text-sm text-foreground-muted'>
          {t.rich('unmeasured', {
            task: chunks => <strong className='font-medium'>{chunks}</strong>,
            link: chunks => <ResourceLink href={pagePath('/admin/system/maintenance-tasks')}>{chunks}</ResourceLink>
          })}
        </p>
      ) : null}
      {value === null ? null : (
        <DetailFields
          fields={[
            { label: failed ? t('lastMeasured') : t('title'), value },
            {
              label: t('measured'),
              value: (
                <DataGridTime
                  value={measuredAt}
                  emptyLabel={t('notMeasured')}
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
const RemoveVolumeAction = ({ hostId, volume }: { hostId: string; volume: PlatformVolume }) => {
  const t = useTranslations('platformDetails')
  const failureText = useFailureText()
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

const deviceField = (
  t: ReturnType<typeof useTranslations<'platformDetails'>>,
  volume: PlatformVolume
): { label: string; value: ReactNode }[] => {
  if (!volume.applicationId) return []
  const href = volumeDeviceHref(volume)
  const name = volume.applicationName || volume.applicationId
  return [
    {
      label: t('fields.device'),
      value: href ? (
        <ResourceLink href={href}>{name}</ResourceLink>
      ) : (
        <span className='text-warning'>{t('volume.removedDevice')}</span>
      )
    },
    { label: t('volume.profile'), value: volume.profile ? volume.profile : t('volume.defaultProfile') }
  ]
}

const VolumeOverview = ({ details }: { details: VolumeOnHost }) => {
  const t = useTranslations('platformDetails')
  const formatters = useFormatters()
  const { hostId, volume, relatedContainers } = details
  const isLocal = isLocalDockerHost(hostId)
  const inspect = readVolumeInspect(details.inspect)
  const optionCount = Object.keys(inspect.options).length

  return (
    <>
      <PlatformDetailPanel
        title={t('volume.panel')}
        summary={`${volume.driver} · ${volume.scope}`}
      >
        <DetailFields
          fields={[
            { label: t('volume.name'), value: volume.name, copyValue: volume.name, fullWidth: true },
            { label: t('network.driver'), value: volume.driver },
            { label: t('network.scope'), value: volume.scope },
            ...deviceField(t, volume),
            { label: t('fields.created'), value: formatters.dateTime(volume.createdAt) },
            {
              label: t('volume.mountpoint'),
              value: inspect.mountpoint ?? t('volume.notReported'),
              copyValue: inspect.mountpoint ?? undefined,
              code: inspect.mountpoint !== null,
              fullWidth: true
            },
            ...(isLocal ? [] : [{ label: t('volume.size.title'), value: t('volume.size.localOnly'), fullWidth: true }])
          ]}
        />
      </PlatformDetailPanel>

      {isLocal ? <VolumeSizePanel volume={volume} /> : null}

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
          <StateView
            kind='empty'
            artwork='inventory'
            title={t('volume.noContainers')}
            description={volumeDeviceHref(volume) ? t('volume.deviceRemounts') : undefined}
          />
        )}
      </PlatformDetailPanel>

      {optionCount ? (
        <PlatformDetailPanel
          title={t('network.driverOptions')}
          phoneOpen={false}
          summary={t('network.optionCount', { count: optionCount })}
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
      <InspectTabLink href={platformResourceViewHref(volumeHref({ hostId, name: volume.name }), 'inspect')} />
    </>
  )
}

const VolumeOverviewLoading = () => {
  const t = useTranslations('platformDetails.volume')
  return <PlatformDetailPanelsLoading titles={[t('panel'), t('size.title'), t('mountedBy')]} />
}

/** The volume's page. It shows the section the address names and stays mounted while that changes. */
export const RuntimeVolumeDetail = (props: { details: VolumeOnHost; hostName?: string | null }) => (
  <RuntimeVolumePageContent
    {...props}
    view={useRouteSection<'inspect'>(['inspect'])}
  />
)

export const RuntimeVolumePageContent = ({
  details,
  hostName = null,
  view = 'overview',
  loading = false
}: {
  details?: VolumeOnHost
  /** Named only when there is more than one Docker host. */
  hostName?: string | null
  view?: PlatformResourceView
  loading?: boolean
}) => {
  const t = useTranslations('platformDetails')
  const { locale } = useFormatters()
  const volume = details?.volume
  const isLocal = details && isLocalDockerHost(details.hostId)
  return (
    <>
      <PageHeader
        page={platformResourceViewPage('/admin/docker/volumes/[hostId]/[name]', view)}
        title={volume?.name ?? <PageTitleSkeleton />}
        resource={volume && hostName ? `${volume.name} · ${hostName}` : undefined}
        actions={
          details && !loading ? (
            <RemoveVolumeAction
              hostId={details.hostId}
              volume={details.volume}
            />
          ) : undefined
        }
        badges={
          <>
            {loading ? <Skeleton className='h-5 w-16' /> : null}
            {volume?.managed ? <Badge variant='success'>{t('volume.badges.managed')}</Badge> : null}
            {volume?.orphaned ? <Badge variant='warning'>{t('volume.badges.removedDevice')}</Badge> : null}
            {volume ? <Badge variant='neutral'>{volume.driver}</Badge> : null}
          </>
        }
        meta={
          volume ? (
            <span className='inline-flex flex-wrap gap-x-2'>
              {isLocal ? (
                <span>{volumeSizeSummary(volume.size, locale).value ?? t('volume.sizeNotMeasured')}</span>
              ) : null}
              <span>
                {isLocal ? '· ' : null}
                {t('volume.mountingCount', { count: volume.containers.length })}
              </span>
            </span>
          ) : undefined
        }
      />
      <PageContent>
        <PlatformResourceViewNavigation
          label={t('navigation.volumeSections')}
          path={details && volumeHref({ hostId: details.hostId, name: details.volume.name })}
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
