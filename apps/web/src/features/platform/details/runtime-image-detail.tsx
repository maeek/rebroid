'use client'

import { useState, type ReactNode } from 'react'
import { IconDownload, IconTrash } from '@tabler/icons-react'
import { useQueryClient } from '@tanstack/react-query'
import { usePathname, useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { MutationButton } from '@/components/ui/mutation-button'
import { ApplicationReference } from '@/features/platform/components/application-reference'
import { ImageUpdateStatus } from '@/features/platform/components/image-update-status'
import { RuntimeImageBadges } from '@/features/platform/components/runtime-image-badges'
import { RuntimeImagePullList } from '@/features/platform/components/runtime-image-pull-list'
import { imageHref } from '@/features/platform/components/runtime-images-section-model'
import { imagePullKey, useRuntimeImagePulls } from '@/features/platform/components/use-runtime-image-pull'
import { RelatedContainersGrid } from '@/features/platform/details/related-containers-grid'
import { useAction } from '@/hooks/use-action'
import { useRouteSection } from '@/hooks/use-route-section'
import { useStreamed } from '@/hooks/use-streamed'
import { toast } from '@/hooks/use-toast'
import { useFormatters } from '@/lib/use-formatters'
import { removePlatformImageAction } from '@/server/orchestrator/platform/image-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { readImageInspect } from '@/shared/model/platform/docker-inspect'
import {
  platformResourceSections,
  platformResourceViewHref,
  platformResourceViewPage,
  type PlatformResourceView
} from '@/shared/model/platform/platform-resource-view'
import { forgetDockerList } from '@/shared/model/platform/seen-docker-lists'
import { imageCreatedAt } from '@/shared/model/runtime-image/image-created-at'
import { imageDisplayName } from '@/shared/model/runtime-image/image-display-name'
import { imageUsage, imageUsageSummary } from '@/shared/model/runtime-image/image-usage'
import { pagePath } from '@/shared/navigation/path'
import { HostName } from '@/shared/ui/host-name'
import { OverviewFacts, OverviewFactsLoading } from '@/shared/ui/overview-facts'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent } from '@/shared/ui/page/page-layout'
import { PageTitleSkeleton } from '@/shared/ui/page/page-title-skeleton'
import { PlatformDetailPanel, PlatformDetailPanelsLoading } from '@/shared/ui/platform/platform-detail-panel'
import { ResourceLink } from '@/shared/ui/resource-link'
import { ResourceTile } from '@/shared/ui/resource-tile/resource-tile'
import {
  androidRuntimeOf,
  ImageConfiguration,
  ImageConfigurationLoading,
  type ImageOnHost
} from './image-configuration-section'
import { DockerInspectView } from './inspect/docker-inspect-view'
import { PlatformResourceViewNavigation } from './platform-resource-view-navigation'
import type { OnDockerHost, PlatformInventoryImage } from '@/shared/contracts/platform'
import type { Streamed } from '@/shared/model/streamed'
import type { DetailField } from '@/shared/ui/detail-fields'
import type { Route } from 'next'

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
  isRemoving = false
}: {
  onPull?: () => void
  onRemove?: () => void
  isPulling?: boolean
  isRemoving?: boolean
}) => {
  const t = useTranslations('platformDetails')

  return (
    <>
      <MutationButton
        type='button'
        variant='secondary'
        disabled={!onPull || isRemoving}
        pending={isPulling}
        pendingLabel={t('image.pulling')}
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

/** Why the image cannot be pulled again, in one line. Nothing when it can. */
const pullBlocked = (
  t: ReturnType<typeof useTranslations<'platformDetails.image'>>,
  { update, updateReference }: PlatformInventoryImage
) => {
  if (updateReference) return undefined
  return update === 'local' ? t('localDescription') : t('noTagDescription')
}

/** The image's page. It shows the section the address names and stays mounted, with a running pull, while that changes. */
export const RuntimeImageDetail = ({
  details,
  hostName
}: {
  details: ImageOnHost
  /** Named only when there is more than one Docker host. */
  hostName?: Streamed<string | null>
}) => {
  const t = useTranslations('platformDetails')
  const tImage = useTranslations('platformDetails.image')
  const client = useQueryClient()
  const router = useRouter()
  const pathname = usePathname()
  const view = useRouteSection(platformResourceSections)
  // An address may name the image by its ID or by a tag, and its sections stay under the one that is open.
  const path = (view === 'overview' ? pathname : pathname.slice(0, -`/${view}`.length)) as Route
  const [removeDialogOpen, setRemoveDialogOpen] = useState(false)
  const { run, pending: isRemoving } = useAction()
  const { hostId, image } = details
  const { updateReference } = image
  const { data: shownHostName = null } = useStreamed(hostName)

  const { pulls, phases, pull } = useRuntimeImagePulls(() => {
    // The address runs ahead of the page while Back is loading another one.
    if (!updateReference || window.location.pathname !== pathname) return
    const href = platformResourceViewHref(imageHref({ hostId, id: updateReference }), view)
    if (href === pathname) router.refresh()
    else router.replace(href)
  })
  const phase = updateReference ? phases.get(imagePullKey(hostId, updateReference)) : undefined
  const pullImage = (reference: string) => void pull({ hostId, registry: 'from-reference', image: reference })

  const removeImage = () =>
    run(
      async () => {
        unwrapActionResult(await removePlatformImageAction({ hostId, id: image.id }))
        toast({ title: t('image.removed') })
        forgetDockerList(client, 'images')
        router.push(pagePath('/admin/docker/images'))
      },
      { failed: t('image.removeError') }
    )

  return (
    <>
      <RuntimeImagePageContent
        details={details}
        hostName={shownHostName}
        path={path}
        view={view}
        description={pullBlocked(tImage, image)}
        updateStatus={
          <ImageUpdateStatus
            image={image}
            phase={phase}
            onPull={isRemoving ? undefined : pullImage}
          />
        }
        actions={
          <RuntimeImageActions
            onPull={updateReference ? () => pullImage(updateReference) : undefined}
            onRemove={() => setRemoveDialogOpen(true)}
            isPulling={phase !== undefined}
            isRemoving={isRemoving}
          />
        }
        feedback={
          <RuntimeImagePullList
            pulls={pulls}
            hosts={[]}
          />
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

/** How many ports the overview names. */
const portsShown = 3

const useImageFacts = (details: ImageOnHost, path: Route, updateStatus: ReactNode): DetailField[] => {
  const t = useTranslations('platformDetails.image')
  const tImages = useTranslations('platform.images')
  const tFields = useTranslations('platformDetails.fields')
  const tCommon = useTranslations('common.values')
  const formatters = useFormatters()
  const { image } = details
  const inspect = readImageInspect(details.inspect)
  const createdAt = imageCreatedAt(image)
  const size = formatters.bytes(image.sizeBytes)
  const configuration = platformResourceViewHref(path, 'configuration')

  return [
    {
      label: tImages('columns.status'),
      // As tall as the text of the other facts, so the button does not push its row apart.
      value: <span className='-my-1 flex min-h-8 min-w-0 items-center'>{updateStatus}</span>
    },
    {
      label: t('size'),
      // Docker answers -1 when it did not work out what the image shares.
      value:
        image.sharedSizeBytes > 0 ? t('sizeShared', { size, shared: formatters.bytes(image.sharedSizeBytes) }) : size
    },
    { label: tFields('created'), value: createdAt ? formatters.dateTime(createdAt) : t('createdUnknown') },
    { label: t('platform'), value: [inspect.os, inspect.architecture].filter(Boolean).join('/') || null },
    { label: t('layers'), value: inspect.layers },
    {
      label: t('config.exposedPorts'),
      value: inspect.exposedPorts.length
        ? t('portList', {
            ports: inspect.exposedPorts.slice(0, portsShown).join(', '),
            more: Math.max(inspect.exposedPorts.length - portsShown, 0)
          })
        : tCommon('none')
    },
    ...(inspect.env.length
      ? [
          {
            label: t('environment'),
            value: <ResourceLink href={configuration}>{t('variableCount', { count: inspect.env.length })}</ResourceLink>
          }
        ]
      : []),
    // The heading names the first tag.
    ...(image.repoTags.length > 1
      ? [
          {
            label: t('tagsLabel'),
            value: <ResourceLink href={configuration}>{t('tagCount', { count: image.repoTags.length })}</ResourceLink>
          }
        ]
      : [])
  ]
}

const ImageUsagePanel = ({ details }: { details: ImageOnHost }) => {
  const t = useTranslations('platformDetails')
  const tImage = useTranslations('platformDetails.image')
  const tUsage = useTranslations('platform.images')
  const { hostId, image, relatedContainers } = details
  const { applications } = image

  return (
    <PlatformDetailPanel
      title={tImage('usedBy')}
      summary={imageUsageSummary(image, tUsage)}
    >
      {applications.length ? (
        <section className='grid gap-2'>
          <h3 className='text-sm font-medium text-foreground'>{tImage('devices')}</h3>
          <p className='text-sm text-foreground-muted'>{tImage('devicesDescription')}</p>
          <ul className='grid gap-2 sm:grid-cols-2'>
            {applications.map(application => (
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
          {applications.length ? (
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
      {applications.length || relatedContainers.length ? null : (
        <p className='text-sm text-foreground-muted'>{tImage('unused')}</p>
      )}
    </PlatformDetailPanel>
  )
}

const ImageOverview = ({
  details,
  path,
  updateStatus
}: {
  details: ImageOnHost
  path: Route
  updateStatus: ReactNode
}) => {
  const t = useTranslations('platformDetails.resource')
  const fields = useImageFacts(details, path, updateStatus)
  return (
    <>
      <PlatformDetailPanel title={t('details')}>
        <OverviewFacts
          label={t('details')}
          fields={fields}
        />
      </PlatformDetailPanel>
      <ImageUsagePanel details={details} />
    </>
  )
}

const ImageOverviewLoading = () => {
  const t = useTranslations('platformDetails')
  return (
    <>
      <PlatformDetailPanel title={t('resource.details')}>
        <OverviewFactsLoading fields={7} />
      </PlatformDetailPanel>
      <PlatformDetailPanelsLoading
        titles={[t('image.usedBy')]}
        fieldCount={2}
      />
    </>
  )
}

export const RuntimeImagePageContent = ({
  details,
  known,
  hostName = null,
  path,
  description,
  updateStatus,
  actions,
  feedback,
  view = 'overview',
  loading = false
}: {
  details?: ImageOnHost
  /** The image as a list showed it, for the heading while the details load. */
  known?: OnDockerHost<PlatformInventoryImage>
  hostName?: string | null
  /** The image's own address, which its sections are links to. */
  path?: Route
  description?: string
  /** Whether there is a newer image, which pulls it. */
  updateStatus?: ReactNode
  actions?: ReactNode
  feedback?: ReactNode
  view?: PlatformResourceView
  loading?: boolean
}) => {
  const t = useTranslations('platformDetails')
  const tUsage = useTranslations('platform.images')
  const image = details?.image ?? known
  const hostId = details?.hostId ?? known?.hostId
  return (
    <>
      <PageHeader
        page={platformResourceViewPage('/admin/docker/images/[hostId]/[id]', view)}
        title={image ? imageDisplayName(image) : <PageTitleSkeleton />}
        leading={
          <ResourceTile
            type='image'
            size='page'
          />
        }
        resource={image && hostName ? `${imageDisplayName(image)} · ${hostName}` : undefined}
        badges={
          image && hostId && androidRuntimeOf({ hostId, image }) ? <RuntimeImageBadges image={image} /> : undefined
        }
        meta={
          <span className='inline-flex flex-wrap gap-x-2'>
            {hostId && hostName ? (
              <HostName
                hostId={hostId}
                name={hostName}
                linked
              />
            ) : null}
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
          resource='image'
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
            updateStatus={updateStatus}
          />
        ) : null}
        {view === 'overview' && (loading || !details) ? <ImageOverviewLoading /> : null}
        {view === 'configuration' && details && path && !loading ? (
          <ImageConfiguration
            details={details}
            path={path}
          />
        ) : null}
        {view === 'configuration' && (loading || !details) ? <ImageConfigurationLoading /> : null}
      </PageContent>
    </>
  )
}
