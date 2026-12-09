'use client'

import { useRef, useState, type ReactNode } from 'react'
import { IconDownload, IconTrash } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { MutationButton } from '@/components/ui/mutation-button'
import { Skeleton } from '@/components/ui/skeleton'
import { RuntimeImageBadges } from '@/features/platform/components/runtime-image-badges'
import {
  RuntimeImagePullNotice,
  RuntimeImagePullStatus
} from '@/features/platform/components/runtime-image-pull-notice'
import { useRuntimeImagePull } from '@/features/platform/components/use-runtime-image-pull'
import { RelatedContainersGrid } from '@/features/platform/details/related-containers-grid'
import { toast } from '@/hooks/use-toast'
import { getDisplayErrorMessage } from '@/lib/error-utils'
import { removePlatformImageAction } from '@/server/orchestrator/platform/image-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { platformResourceViewHref, type PlatformResourceView } from '@/shared/model/platform/platform-resource-view'
import { imageDisplayName } from '@/shared/model/runtime-image/image-display-name'
import { resolvePlatformImageRuntimeMetadata } from '@/shared/model/runtime-image/runtime-image-metadata'
import { DetailFields, type DetailField } from '@/shared/ui/detail-fields'
import { JsonViewer } from '@/shared/ui/json-viewer'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent } from '@/shared/ui/page/page-layout'
import { PlatformDetailPanel } from '@/shared/ui/platform/platform-detail-panel'
import { formatPlatformBytes, formatPlatformDate } from '@/shared/ui/platform/platform-detail-parts'
import { PlatformLabelsSection } from '@/shared/ui/platform/platform-labels-section'
import { StateView } from '@/shared/ui/state-view'
import { readImageInspect } from './inspect/docker-inspect'
import { InspectTabLink } from './inspect-tab-link'
import { PlatformResourceViewNavigation } from './platform-resource-view-navigation'
import type { PlatformImageDetails } from '@/shared/contracts/platform'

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
        description: getDisplayErrorMessage(error),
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
        title={`Remove “${imageDisplayName(image)}”?`}
        description='Permanently remove this image from Docker. Images used by containers may require additional cleanup.'
        confirmLabel='Remove image'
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

const countLabel = (count: number, singular: string) => `${count} ${count === 1 ? singular : `${singular}s`}`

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
        summary={formatPlatformBytes(image.sizeBytes)}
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
                formatPlatformBytes(image.sizeBytes),
                `virtual ${formatPlatformBytes(image.virtualSizeBytes)}`,
                `${formatPlatformBytes(image.sharedSizeBytes)} shared`
              ].join(' · ')
            },
            { label: 'Created', value: formatPlatformDate(image.createdAt) },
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
        summary={relatedContainers.length ? countLabel(relatedContainers.length, 'container') : 'Not in use'}
      >
        {relatedContainers.length ? (
          <>
            <p className='text-sm text-foreground-muted'>Remove is blocked until these containers are removed.</p>
            <RelatedContainersGrid
              containers={relatedContainers}
              relation='application'
            />
          </>
        ) : (
          <StateView
            kind='empty'
            artwork='inventory'
            title='No local containers reference this image.'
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

const ImageOverviewLoading = () => (
  <>
    {['Image', 'Used by'].map(title => (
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
  const inUse = image ? image.containers > 0 : false
  return (
    <>
      <PageHeader
        section={{ label: 'Docker' }}
        breadcrumbLabel={image ? undefined : 'Image'}
        trail={[{ label: 'Images', href: '/runtime/images' }]}
        title={image ? imageDisplayName(image) : <Skeleton className='h-9 w-64 max-w-full max-sm:h-7' />}
        badges={image ? <RuntimeImageBadges image={image} /> : <Skeleton className='h-5 w-24' />}
        meta={
          <span className='inline-flex flex-wrap gap-x-2'>
            <span className='font-mono'>{image?.shortId}</span>
            {image ? (
              <span>· {inUse ? `In use · ${countLabel(image.containers, 'container')}` : 'Not in use'}</span>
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
          <JsonViewer
            title='Raw inspect'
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
