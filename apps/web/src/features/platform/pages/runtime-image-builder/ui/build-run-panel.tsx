import type { ReactNode } from 'react'
import { IconCheck, IconX } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { MutationButton } from '@/components/ui/mutation-button'
import { Skeleton } from '@/components/ui/skeleton'
import { StateTransition } from '@/components/ui/state-transition'
import { inventoryLabels } from '@/shared/model/applications/inventory-labels'
import { localDockerHostId } from '@/shared/model/platform/docker-host'
import { DetailFields } from '@/shared/ui/detail-fields'
import { PageBarAction } from '@/shared/ui/page/page-action-bar'
import { PlatformResourceSection } from '@/shared/ui/platform/platform-resource-section'
import { ResourceLink } from '@/shared/ui/resource-link'
import { StateView } from '@/shared/ui/state-view'
import { imageHref } from '../../../components/runtime-images-section-model'
import type { UploadProgress } from '../model/dockerfile-context-types'
import type { ContainerImageBuildJob } from '@/shared/contracts/platform'
import type { Route } from 'next'

export const BuildRunPanel = ({
  job,
  starting = false,
  contextUpload,
  running,
  cancelling,
  settingDefault = false,
  onCancel,
  onSetAsDefault,
  createAppHref,
  children,
  loading = false
}: {
  job: ContainerImageBuildJob | null
  starting?: boolean
  contextUpload?: UploadProgress | null
  running: boolean
  cancelling: boolean
  settingDefault?: boolean
  onCancel: () => void
  onSetAsDefault: () => void
  createAppHref: Route
  children?: ReactNode
  loading?: boolean
}) => {
  const t = useTranslations('platformImageBuilder')
  if (!loading && !starting && !job) {
    return (
      <StateView
        kind='empty'
        scope='page'
        headingLevel={2}
        artwork='build'
        artworkSize='panel'
        title={t('run.emptyTitle')}
        description={t('run.emptyDescription')}
      />
    )
  }

  let tone: 'neutral' | 'success' | 'danger' = 'neutral'
  if (job?.status === 'succeeded') tone = 'success'
  if (job?.status === 'failed') tone = 'danger'
  return (
    <PlatformResourceSection
      surface='plain'
      title={t('run.title')}
      contentClassName='gap-5'
      actions={
        running && !starting ? (
          <PageBarAction
            place='section'
            icon={IconX}
            label={t('actions.cancelBuild')}
            pending={cancelling}
            onClick={onCancel}
          >
            <MutationButton
              type='button'
              variant='ghost'
              animate
              pending={cancelling}
              pendingLabel={t('actions.cancelling')}
              onClick={onCancel}
            >
              {t('actions.cancelBuild')}
            </MutationButton>
          </PageBarAction>
        ) : undefined
      }
    >
      {loading ? (
        <Skeleton className='h-20 w-full' />
      ) : (
        <>
          {starting ? (
            <div
              role='status'
              aria-atomic='true'
              className='grid gap-1 text-sm'
            >
              <p className='font-medium'>{contextUpload ? t('run.uploadingContext') : t('run.submitting')}</p>
              {contextUpload && contextUpload.total > 0 ? (
                <p className='tabular-nums text-foreground-muted'>
                  {t('run.filesUploaded', { completed: contextUpload.completed, total: contextUpload.total })}
                </p>
              ) : null}
            </div>
          ) : null}
          {!starting && job ? (
            <>
              <div
                className='flex flex-wrap items-center gap-3'
                role='status'
              >
                <Badge variant={tone}>
                  <StateTransition
                    identity={job.id}
                    state={job.status}
                  >
                    {job.status === 'succeeded' ? (
                      <IconCheck
                        aria-hidden
                        className='size-3.5'
                      />
                    ) : null}
                    {t('run.status', { status: job.status })}
                  </StateTransition>
                </Badge>
                <span className='min-w-0 break-all font-mono text-sm'>{job.targetImage}</span>
              </div>
              {job.error ? <p className='text-sm text-foreground-muted [overflow-wrap:anywhere]'>{job.error}</p> : null}
              {children}
              <StateTransition
                as='div'
                identity={job.id}
                state={job.status}
                className='grid gap-5 empty:hidden'
              >
                {job.status === 'succeeded' ? (
                  <>
                    <DetailFields
                      fields={[
                        {
                          label: t('run.builtImage'),
                          value: job.imageId ? (
                            <ResourceLink href={imageHref({ hostId: localDockerHostId, id: job.imageId })}>
                              {job.targetImage}
                            </ResourceLink>
                          ) : (
                            job.targetImage
                          ),
                          copyValue: job.targetImage
                        }
                      ]}
                    />
                    <div className='flex flex-wrap gap-2'>
                      <Button asChild>
                        <Link href={createAppHref}>{inventoryLabels.create}</Link>
                      </Button>
                      <MutationButton
                        type='button'
                        variant='secondary'
                        pending={settingDefault}
                        pendingLabel={t('run.updatingDefault')}
                        onClick={onSetAsDefault}
                      >
                        {t('run.useAsDefault')}
                      </MutationButton>
                    </div>
                  </>
                ) : null}
              </StateTransition>
            </>
          ) : null}
        </>
      )}
    </PlatformResourceSection>
  )
}
