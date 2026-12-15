'use client'

import { useRef, useState, type ReactNode } from 'react'
import { IconDownload, IconTrash } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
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
import { removeResourceCopy } from '@/features/platform/components/runtime-remove-copy'
import { useRuntimeImagePull } from '@/features/platform/components/use-runtime-image-pull'
import { PlatformLabelsSection } from '@/features/platform/details/platform-labels-section'
import { RelatedContainersGrid } from '@/features/platform/details/related-containers-grid'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { formatDateLocale } from '@/lib/format'
import { formatBytes } from '@/lib/format-bytes'
import { countLabel } from '@/lib/plural'
import { removePlatformImageAction } from '@/server/orchestrator/platform/image-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { platformResourceViewHref, type PlatformResourceView } from '@/shared/model/platform/platform-resource-view'
import { imageDisplayName } from '@/shared/model/runtime-image/image-display-name'
import { imageUsage, imageUsageSummary } from '@/shared/model/runtime-image/image-usage'
import { resolvePlatformImageRuntimeMetadata } from '@/shared/model/runtime-image/runtime-image-metadata'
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

/** Removing an image a device runs is allowed; the device pulls it again on its next start. */
const removeImageDescription = (image: PlatformInventoryImage) => {
  const base = 'Permanently remove this image from Docker. Images used by containers may require additional cleanup.'
  if (!image.applications.length) return base
  const devices = image.applications.length === 1 ? '1 device is' : `${image.applications.length} devices are`
  return `${base} ${devices} configured to run it and must pull it again before starting.`
}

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
}) => (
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
      Pull again
    </MutationButton>
    <Button
      type='button'
      variant='danger'
      disabled={!onRemove || isRemoving || isPulling}
      onClick={onRemove}
    >
      <IconTrash className='size-4' />
      Remove
    </Button>
  </>
)

export const RuntimeImageDetail = ({
  details,
  view = 'overview'
}: {
  details: PlatformImageDetails
  view?: PlatformResourceView
}) => {
  const failureText = useFailureText()
  const router = useRouter()
  const [removeDialogOpen, setRemoveDialogOpen] = useState(false)
  const [isRemoving, setIsRemoving] = useState(false)
  const image = details.image
  const pullReference = image.repoTags[0] ?? image.repoDigests[0]

  const pullSourcePath = useRef<string>(null)
  const pull = useRuntimeImagePull(() => {
    if (pullReference && window.location.pathname === pullSourcePath.current) {
      router.replace(`/runtime/images/${encodeURIComponent(pullReference)}`)
    }
  })
  const pullImage = () => {
    if (!pullReference || pull.pending || isRemoving) return
    pullSourcePath.current = window.location.pathname
    void pull.start('from-reference', pullReference)
  }

  const removeImage = async () => {
    setIsRemoving(true)
    try {
      unwrapActionResult(await removePlatformImageAction(image.id))
      toast({ title: 'Image removed' })
      router.push('/runtime/images')
    } catch (error) {
      toast({
        title: 'Could not remove image',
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
        view={view}
        description={pullReference ? undefined : 'This image has no registry tag or digest.'}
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
        {...removeResourceCopy('image', [imageDisplayName(image)])}
        description={removeImageDescription(image)}
        pending={isRemoving}
        pendingLabel='Removing…'
        onConfirm={() => void removeImage()}
        onOpenChange={setRemoveDialogOpen}
      />
    </>
  )
}

const runtimeKindLabel = { redroid: 'ReDroid', generic: 'Generic Android' } as const
const gmsModeLabel = { none: 'None', microg: 'microG', gapps: 'Google apps' } as const
const spoofingLabel = {
  not_applicable: 'Not applicable',
  external_required: 'Needs an external module',
  present_unverified: 'Present, not verified',
  verified: 'Verified'
} as const
const metadataSourceLabel = {
  stored: 'Set in Rebroid',
  labels: 'Read from the image labels',
  name: 'Detected from the image name'
} as const

const ImageOverview = ({ details }: { details: PlatformImageDetails }) => {
  const { image, relatedContainers } = details
  const inspect = readImageInspect(details.inspect)
  const runtime = resolvePlatformImageRuntimeMetadata(image)
  const reference = image.repoTags[0] ?? image.repoDigests[0]
  const imagePath = `/runtime/images/${encodeURIComponent(image.id)}`
  const config: DetailField[] = [
    ...(inspect.entrypoint ? [{ label: 'Entrypoint', value: inspect.entrypoint, code: true }] : []),
    ...(inspect.workingDir ? [{ label: 'Working directory', value: inspect.workingDir, code: true }] : []),
    ...(inspect.user ? [{ label: 'User', value: inspect.user, code: true }] : []),
    ...(inspect.command
      ? [{ label: 'Command', value: inspect.command, copyValue: inspect.command, code: true, fullWidth: true }]
      : []),
    {
      label: 'Exposed ports',
      value: inspect.exposedPorts.length ? inspect.exposedPorts.join(', ') : 'None',
      code: inspect.exposedPorts.length > 0
    },
    ...(inspect.volumes.length ? [{ label: 'Volumes', value: inspect.volumes.join(', '), code: true }] : []),
    ...inspect.env.map(variable => ({
      label: variable.name,
      value: variable.value || 'Empty',
      copyValue: variable.value || undefined,
      code: true,
      fullWidth: variable.value.length > 40
    }))
  ]

  return (
    <>
      <PlatformDetailPanel
        title='Image'
        summary={formatBytes(image.sizeBytes)}
      >
        <DetailFields
          fields={[
            {
              label: 'Reference',
              value: reference ?? 'No registry tag or digest',
              copyValue: reference,
              code: Boolean(reference),
              fullWidth: true
            },
            {
              label: 'Size',
              value: [
                formatBytes(image.sizeBytes),
                `virtual ${formatBytes(image.virtualSizeBytes)}`,
                `${formatBytes(image.sharedSizeBytes)} shared`
              ].join(' · ')
            },
            { label: 'Created', value: formatDateLocale(image.createdAt) },
            {
              label: 'Platform',
              value: [inspect.os, inspect.architecture].filter(Boolean).join('/') || 'unknown'
            },
            { label: 'Layers', value: inspect.layers ?? 'unknown' },
            { label: 'Image ID', value: image.id, copyValue: image.id, code: true, fullWidth: true }
          ]}
        />
      </PlatformDetailPanel>

      <PlatformDetailPanel
        title='Used by'
        summary={imageUsageSummary(image)}
      >
        {image.applications.length ? (
          <section className='grid gap-2'>
            <h3 className='text-sm font-medium text-foreground'>Devices</h3>
            <p className='text-sm text-foreground-muted'>
              Configured to run this image. A device creates its container from it when it starts, even after its
              container was removed.
            </p>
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
            {image.applications.length ? <h3 className='text-sm font-medium text-foreground'>Containers</h3> : null}
            <p className='text-sm text-foreground-muted'>Remove is blocked until these containers are removed.</p>
            <RelatedContainersGrid
              containers={relatedContainers}
              relation='application'
            />
          </section>
        ) : null}
        {imageUsage(image) === 'in-use' || relatedContainers.length ? null : (
          <StateView
            kind='empty'
            artwork='inventory'
            title='No device or local container uses this image.'
          />
        )}
      </PlatformDetailPanel>

      {runtime.metadata.runtimeKind === 'redroid' || image.runtimeMetadata ? (
        <PlatformDetailPanel
          title='Android runtime'
          phoneOpen={false}
          summary={[
            runtimeKindLabel[runtime.metadata.runtimeKind],
            runtime.metadata.androidVersion ? `Android ${runtime.metadata.androidVersion}` : null
          ]
            .filter(Boolean)
            .join(' · ')}
        >
          <DetailFields
            fields={[
              { label: 'Runtime', value: runtimeKindLabel[runtime.metadata.runtimeKind] },
              { label: 'Android version', value: runtime.metadata.androidVersion ?? 'Unknown' },
              { label: 'Architecture', value: runtime.metadata.architecture ?? 'Unknown' },
              { label: 'Google services', value: gmsModeLabel[runtime.metadata.gmsMode] },
              { label: 'Signature spoofing', value: spoofingLabel[runtime.metadata.signatureSpoofing] },
              { label: 'Source', value: metadataSourceLabel[runtime.source] }
            ]}
          />
        </PlatformDetailPanel>
      ) : null}

      <PlatformDetailPanel
        title='References'
        phoneOpen={false}
        summary={`${countLabel(image.repoTags.length, 'tag')} · ${countLabel(image.repoDigests.length, 'digest')}`}
      >
        <DetailFields
          fields={[
            {
              label: `Tags · ${image.repoTags.length}`,
              value: image.repoTags.length ? image.repoTags.join('\n') : 'None',
              copyValue: image.repoTags.join('\n') || undefined,
              code: image.repoTags.length > 0,
              fullWidth: true
            },
            {
              label: `Digests · ${image.repoDigests.length}`,
              value: image.repoDigests.length ? image.repoDigests.join('\n') : 'None',
              copyValue: image.repoDigests.join('\n') || undefined,
              code: image.repoDigests.length > 0,
              fullWidth: true
            }
          ]}
        />
      </PlatformDetailPanel>

      <PlatformDetailPanel
        title='Default container config'
        phoneOpen={false}
        summary='What a new container starts with'
      >
        <p className='text-sm text-foreground-muted'>What a new container starts with unless it overrides these.</p>
        <DetailFields fields={config} />
      </PlatformDetailPanel>

      <PlatformLabelsSection
        labels={image.labels}
        resource='image'
      />
      <InspectTabLink href={platformResourceViewHref(imagePath, 'inspect')} />
    </>
  )
}

const ImageOverviewLoading = () => <PlatformDetailPanelsLoading titles={['Image', 'Used by']} />

export const RuntimeImagePageContent = ({
  details,
  description,
  actions,
  feedback,
  view = 'overview',
  loading = false
}: {
  details?: PlatformImageDetails
  description?: string
  actions?: ReactNode
  feedback?: ReactNode
  view?: PlatformResourceView
  loading?: boolean
}) => {
  const image = details?.image
  return (
    <>
      <PageHeader
        section={{ label: 'Docker' }}
        breadcrumbLabel={image ? undefined : 'Image'}
        trail={[{ label: 'Images', href: '/runtime/images' }]}
        title={image ? imageDisplayName(image) : <PageTitleSkeleton />}
        badges={image ? <RuntimeImageBadges image={image} /> : <Skeleton className='h-5 w-24' />}
        meta={
          <span className='inline-flex flex-wrap gap-x-2'>
            <span className='font-mono'>{image?.shortId}</span>
            {image ? (
              <span>
                · {imageUsage(image) === 'in-use' ? `In use · ${imageUsageSummary(image)}` : imageUsageSummary(image)}
              </span>
            ) : null}
          </span>
        }
        description={description}
        actions={actions ?? <RuntimeImageActions />}
      />
      <PageContent>
        <PlatformResourceViewNavigation
          label='Image sections'
          path={image ? `/runtime/images/${encodeURIComponent(image.id)}` : undefined}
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
        {view === 'overview' && details && !loading ? <ImageOverview details={details} /> : null}
        {view === 'overview' && (loading || !details) ? <ImageOverviewLoading /> : null}
      </PageContent>
    </>
  )
}
