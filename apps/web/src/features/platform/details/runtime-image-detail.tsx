'use client'

import { useState, type ReactNode } from 'react'
import { IconDownload, IconTrash } from '@tabler/icons-react'
import { usePathname, useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { MutationButton } from '@/components/ui/mutation-button'
import { Skeleton } from '@/components/ui/skeleton'
import { ApplicationReference } from '@/features/platform/components/application-reference'
import { RuntimeImageBadges } from '@/features/platform/components/runtime-image-badges'
import {
  RuntimeImagePullNotice,
  RuntimeImagePullStatus
} from '@/features/platform/components/runtime-image-pull-notice'
import { imageHref } from '@/features/platform/components/runtime-images-section-model'
import { useRuntimeImagePull } from '@/features/platform/components/use-runtime-image-pull'
import { PlatformLabelsSection } from '@/features/platform/details/platform-labels-section'
import { RelatedContainersGrid } from '@/features/platform/details/related-containers-grid'
import { useFailureText } from '@/hooks/use-failure-text'
import { useRouteSection } from '@/hooks/use-route-section'
import { toast } from '@/hooks/use-toast'
import { useFormatters } from '@/lib/use-formatters'
import { removePlatformImageAction } from '@/server/orchestrator/platform/image-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { isLocalDockerHost } from '@/shared/model/platform/docker-host'
import {
  platformResourceViewHref,
  platformResourceViewPage,
  type PlatformResourceView
} from '@/shared/model/platform/platform-resource-view'
import { imageDisplayName } from '@/shared/model/runtime-image/image-display-name'
import { imageUsage, imageUsageSummary } from '@/shared/model/runtime-image/image-usage'
import { resolvePlatformImageRuntimeMetadata } from '@/shared/model/runtime-image/runtime-image-metadata'
import { pagePath } from '@/shared/navigation/path'
import { DetailFields, type DetailField } from '@/shared/ui/detail-fields'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent } from '@/shared/ui/page/page-layout'
import { PageTitleSkeleton } from '@/shared/ui/page/page-title-skeleton'
import { PlatformDetailPanel, PlatformDetailPanelsLoading } from '@/shared/ui/platform/platform-detail-panel'
import { StateView } from '@/shared/ui/state-view'
import { readImageInspect } from './inspect/docker-inspect'
import { DockerInspectView } from './inspect/docker-inspect-view'
import { InspectTabLink } from './inspect-tab-link'
import { PlatformResourceViewNavigation } from './platform-resource-view-navigation'
import type { PlatformImageDetails, PlatformInventoryImage } from '@/shared/contracts/platform'
import type { Route } from 'next'

type ImageOnHost = PlatformImageDetails & { hostId: string }

/** Removing an image a device runs is allowed; the device pulls it again on its next start. */
const removeImageDescription = (
  t: ReturnType<typeof useTranslations<'platformDetails.image'>>,
  image: PlatformInventoryImage
) =>
  image.applications.length
    ? t('removeDescriptionWithDevices', { count: image.applications.length })
    : t('removeDescription')

const RuntimeImageActions = ({
  onPull,
  onRemove,
  isPulling = false,
  isRemoving = false,
  pullStatus
}: {
  onPull?: () => void
  onRemove?: () => void
  isPulling?: boolean
  isRemoving?: boolean
  pullStatus?: string
}) => {
  const t = useTranslations('platformDetails')

  return (
    <>
      <MutationButton
        type='button'
        variant='secondary'
        disabled={!onPull || isRemoving}
        pending={isPulling}
        pendingLabel={pullStatus}
        animate
        onClick={onPull}
      >
        <IconDownload className='size-4' />
        {t('image.pullAgain')}
      </MutationButton>
      <Button
        type='button'
        variant='danger'
        disabled={!onRemove || isRemoving || isPulling}
        onClick={onRemove}
      >
        <IconTrash className='size-4' />
        {t('resource.remove')}
      </Button>
    </>
  )
}

/** The image's page. It shows the section the address names and stays mounted, with a running pull, while that changes. */
export const RuntimeImageDetail = ({
  details,
  hostName = null
}: {
  details: ImageOnHost
  /** Named only when there is more than one Docker host. */
  hostName?: string | null
}) => {
  const t = useTranslations('platformDetails')
  const tImage = useTranslations('platformDetails.image')
  const failureText = useFailureText()
  const router = useRouter()
  const pathname = usePathname()
  const view = useRouteSection(['inspect'])
  // An address may name the image by its ID or by a tag, and its sections stay under the one that is open.
  const path = (view === 'overview' ? pathname : pathname.slice(0, -`/${view}`.length)) as Route
  const [removeDialogOpen, setRemoveDialogOpen] = useState(false)
  const [isRemoving, setIsRemoving] = useState(false)
  const { hostId, image } = details
  const pullReference = image.repoTags[0] ?? image.repoDigests[0]

  const pull = useRuntimeImagePull(() => {
    // The address runs ahead of the page while Back is loading another one.
    if (!pullReference || window.location.pathname !== pathname) return
    const href = platformResourceViewHref(imageHref({ hostId, id: pullReference }), view)
    if (href === pathname) router.refresh()
    else router.replace(href)
  })
  const pullImage = () => {
    if (!pullReference || pull.pending || isRemoving) return
    void pull.start('from-reference', pullReference, hostId)
  }

  const removeImage = async () => {
    setIsRemoving(true)
    try {
      unwrapActionResult(await removePlatformImageAction({ hostId, id: image.id }))
      toast({ title: t('image.removed') })
      router.push(pagePath('/admin/docker/images'))
    } catch (error) {
      toast({
        title: t('image.removeError'),
        ...failureText.toastFields(error),
        variant: 'danger'
      })
    } finally {
      setIsRemoving(false)
    }
  }

  return (
    <>
      <RuntimeImagePageContent
        details={details}
        hostName={hostName}
        path={path}
        view={view}
        description={pullReference ? undefined : t('image.noReferenceDescription')}
        actions={
          <RuntimeImageActions
            onPull={pullReference ? pullImage : undefined}
            onRemove={() => setRemoveDialogOpen(true)}
            isPulling={pull.pending}
            pullStatus={pull.status}
            isRemoving={isRemoving}
          />
        }
        feedback={
          <>
            <RuntimeImagePullStatus
              pending={pull.pending}
              status={pull.status}
              stale={pull.stale}
            />
            {pull.failure ? <RuntimeImagePullNotice failure={pull.failure} /> : null}
          </>
        }
      />

      <ConfirmMutationDialog
        open={removeDialogOpen}
        title={t('resource.removeTitle', { name: imageDisplayName(image) })}
        confirmLabel={t('image.removeConfirm')}
        description={removeImageDescription(tImage, image)}
        pending={isRemoving}
        pendingLabel={t('resource.removing')}
        onConfirm={() => void removeImage()}
        onOpenChange={setRemoveDialogOpen}
      />
    </>
  )
}

const ImageOverview = ({ details, path }: { details: ImageOnHost; path: Route }) => {
  const t = useTranslations('platformDetails')
  const tImage = useTranslations('platformDetails.image')
  const tUsage = useTranslations('platform.images')
  const tCommon = useTranslations('common.values')
  const formatters = useFormatters()
  const { hostId, image, relatedContainers } = details
  const inspect = readImageInspect(details.inspect)
  // Devices run on Rebroid's own host, so only there does it matter what Android an image holds.
  const isLocal = isLocalDockerHost(hostId)
  const runtime = resolvePlatformImageRuntimeMetadata(image)
  const reference = image.repoTags[0] ?? image.repoDigests[0]
  const config: DetailField[] = [
    ...(inspect.entrypoint ? [{ label: tImage('config.entrypoint'), value: inspect.entrypoint, code: true }] : []),
    ...(inspect.workingDir ? [{ label: tImage('config.workingDir'), value: inspect.workingDir, code: true }] : []),
    ...(inspect.user ? [{ label: tImage('config.user'), value: inspect.user, code: true }] : []),
    ...(inspect.command
      ? [
          {
            label: tImage('config.command'),
            value: inspect.command,
            copyValue: inspect.command,
            code: true,
            fullWidth: true
          }
        ]
      : []),
    {
      label: tImage('config.exposedPorts'),
      value: inspect.exposedPorts.length ? inspect.exposedPorts.join(', ') : tCommon('none'),
      code: inspect.exposedPorts.length > 0
    },
    ...(inspect.volumes.length
      ? [{ label: tImage('config.volumes'), value: inspect.volumes.join(', '), code: true }]
      : []),
    ...inspect.env.map(variable => ({
      label: variable.name,
      value: variable.value || t('labels.emptyValue'),
      copyValue: variable.value || undefined,
      code: true,
      fullWidth: variable.value.length > 40
    }))
  ]

  return (
    <>
      <PlatformDetailPanel
        title={tImage('panel')}
        summary={formatters.bytes(image.sizeBytes)}
      >
        <DetailFields
          fields={[
            {
              label: tImage('reference'),
              value: reference ?? tImage('noReference'),
              copyValue: reference,
              code: Boolean(reference),
              fullWidth: true
            },
            {
              label: tImage('size'),
              value: tImage(image.sharedSizeBytes < 0 ? 'sizeValueUnshared' : 'sizeValue', {
                size: formatters.bytes(image.sizeBytes),
                virtual: formatters.bytes(image.virtualSizeBytes),
                // Docker answers -1 when it did not work it out.
                shared: formatters.bytes(Math.max(image.sharedSizeBytes, 0))
              })
            },
            { label: t('fields.created'), value: formatters.dateTime(image.createdAt) },
            {
              label: tImage('platform'),
              value: [inspect.os, inspect.architecture].filter(Boolean).join('/') || tCommon('unknown')
            },
            { label: tImage('layers'), value: inspect.layers ?? tCommon('unknown') },
            { label: tImage('id'), value: image.id, copyValue: image.id, code: true, fullWidth: true }
          ]}
        />
      </PlatformDetailPanel>

      <PlatformDetailPanel
        title={tImage('usedBy')}
        summary={imageUsageSummary(image, tUsage)}
      >
        {image.applications.length ? (
          <section className='grid gap-2'>
            <h3 className='text-sm font-medium text-foreground'>{tImage('devices')}</h3>
            <p className='text-sm text-foreground-muted'>{tImage('devicesDescription')}</p>
            <ul className='grid gap-2 sm:grid-cols-2'>
              {image.applications.map(application => (
                <li key={application.id}>
                  <ApplicationReference
                    id={application.id}
                    name={application.name}
                  />
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {relatedContainers.length ? (
          <section className='grid gap-2'>
            {image.applications.length ? (
              <h3 className='text-sm font-medium text-foreground'>{t('header.containers')}</h3>
            ) : null}
            <p className='text-sm text-foreground-muted'>{tImage('removeBlocked')}</p>
            <RelatedContainersGrid
              hostId={hostId}
              containers={relatedContainers}
              relation='application'
            />
          </section>
        ) : null}
        {imageUsage(image) === 'in-use' || relatedContainers.length ? null : (
          <StateView
            kind='empty'
            artwork='inventory'
            title={isLocal ? tImage('unused') : tUsage('notInUse')}
          />
        )}
      </PlatformDetailPanel>

      {isLocal && (runtime.metadata.runtimeKind === 'redroid' || image.runtimeMetadata) ? (
        <PlatformDetailPanel
          title={tImage('runtime.title')}
          phoneOpen={false}
          summary={[
            tImage(`runtime.kinds.${runtime.metadata.runtimeKind}`),
            runtime.metadata.androidVersion
              ? tImage('runtime.androidVersionValue', { version: runtime.metadata.androidVersion })
              : null
          ]
            .filter(Boolean)
            .join(' · ')}
        >
          <DetailFields
            fields={[
              { label: tImage('runtime.runtime'), value: tImage(`runtime.kinds.${runtime.metadata.runtimeKind}`) },
              { label: tImage('runtime.androidVersion'), value: runtime.metadata.androidVersion ?? tCommon('unknown') },
              { label: tImage('runtime.architecture'), value: runtime.metadata.architecture ?? tCommon('unknown') },
              { label: tImage('runtime.gms'), value: tImage(`runtime.gmsModes.${runtime.metadata.gmsMode}`) },
              {
                label: tImage('runtime.spoofing'),
                value: tImage(`runtime.spoofingStates.${runtime.metadata.signatureSpoofing}`)
              },
              { label: tImage('runtime.source'), value: tImage(`runtime.sources.${runtime.source}`) }
            ]}
          />
        </PlatformDetailPanel>
      ) : null}

      <PlatformDetailPanel
        title={tImage('references')}
        phoneOpen={false}
        summary={tImage('referencesSummary', { tags: image.repoTags.length, digests: image.repoDigests.length })}
      >
        <DetailFields
          fields={[
            {
              label: tImage('tags', { count: image.repoTags.length }),
              value: image.repoTags.length ? image.repoTags.join('\n') : tCommon('none'),
              copyValue: image.repoTags.join('\n') || undefined,
              code: image.repoTags.length > 0,
              fullWidth: true
            },
            {
              label: tImage('digests', { count: image.repoDigests.length }),
              value: image.repoDigests.length ? image.repoDigests.join('\n') : tCommon('none'),
              copyValue: image.repoDigests.join('\n') || undefined,
              code: image.repoDigests.length > 0,
              fullWidth: true
            }
          ]}
        />
      </PlatformDetailPanel>

      <PlatformDetailPanel
        title={tImage('config.title')}
        phoneOpen={false}
        summary={tImage('config.summary')}
      >
        <p className='text-sm text-foreground-muted'>{tImage('config.description')}</p>
        <DetailFields fields={config} />
      </PlatformDetailPanel>

      <PlatformLabelsSection
        labels={image.labels}
        resource='image'
      />
      <InspectTabLink href={platformResourceViewHref(path, 'inspect')} />
    </>
  )
}

const ImageOverviewLoading = () => {
  const t = useTranslations('platformDetails.image')
  return <PlatformDetailPanelsLoading titles={[t('panel'), t('usedBy')]} />
}

export const RuntimeImagePageContent = ({
  details,
  hostName = null,
  path,
  description,
  actions,
  feedback,
  view = 'overview',
  loading = false
}: {
  details?: ImageOnHost
  hostName?: string | null
  /** The image's own address; undefined while loading. */
  path?: Route
  description?: string
  actions?: ReactNode
  feedback?: ReactNode
  view?: PlatformResourceView
  loading?: boolean
}) => {
  const t = useTranslations('platformDetails')
  const tUsage = useTranslations('platform.images')
  const image = details?.image
  // The badges say what Android an image holds.
  const isLocal = details && isLocalDockerHost(details.hostId)
  const badges = image ? isLocal && <RuntimeImageBadges image={image} /> : <Skeleton className='h-5 w-24' />
  return (
    <>
      <PageHeader
        page={platformResourceViewPage('/admin/docker/images/[hostId]/[id]', view)}
        title={image ? imageDisplayName(image) : <PageTitleSkeleton />}
        resource={image && hostName ? `${imageDisplayName(image)} · ${hostName}` : undefined}
        badges={badges}
        meta={
          <span className='inline-flex flex-wrap gap-x-2'>
            <span className='font-mono'>{image?.shortId}</span>
            {image ? (
              <span>
                {'· '}
                {imageUsage(image) === 'in-use'
                  ? t('image.inUse', { summary: imageUsageSummary(image, tUsage) })
                  : imageUsageSummary(image, tUsage)}
              </span>
            ) : null}
          </span>
        }
        description={description}
        actions={actions ?? <RuntimeImageActions />}
      />
      <PageContent>
        <PlatformResourceViewNavigation
          label={t('navigation.imageSections')}
          path={path}
          view={view}
        />
        {feedback}
        {view === 'inspect' ? (
          <DockerInspectView
            resource='image'
            value={details?.inspect ?? null}
            loading={loading || !details}
          />
        ) : null}
        {view === 'overview' && details && path && !loading ? (
          <ImageOverview
            details={details}
            path={path}
          />
        ) : null}
        {view === 'overview' && (loading || !details) ? <ImageOverviewLoading /> : null}
      </PageContent>
    </>
  )
}
