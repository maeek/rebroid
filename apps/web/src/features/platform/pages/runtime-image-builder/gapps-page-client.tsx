'use client'

import { IconChevronDown, IconHammer, IconX } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { pagePath } from '@/shared/navigation/path'
import { PageBarAction } from '@/shared/ui/page/page-action-bar'
import { useGappsBuildController } from './hooks/use-gapps-build-controller'
import { GappsBuildConfiguration } from './sections/gapps-build-configuration'
import { GappsBuildProgress } from './sections/gapps-build-progress'
import { ImageBuilderColumns, ImageBuilderLayout } from './ui/image-builder-layout'
import type { GappsBuildController } from './hooks/use-gapps-build-controller'
import type { ContainerImageBuildJob, GappsBuildPresetsResponse } from '@/shared/contracts/platform'

type GappsBuilderProps = {
  presetResponse: GappsBuildPresetsResponse
  initialJob: ContainerImageBuildJob | null
  uploadedApkId?: string
}

export const GappsBuilderContent = ({
  controller,
  resources,
  loading = false
}: {
  controller: GappsBuildController
  resources: GappsBuildPresetsResponse['resources']
  loading?: boolean
}) => {
  const t = useTranslations('platformImageBuilder')
  const blocked =
    loading ||
    !resources.canBuild ||
    !controller.preset ||
    Boolean(controller.targetImageError) ||
    controller.isClearing ||
    controller.isCancelling
  return (
    <ImageBuilderLayout
      mode='gapps'
      actions={
        controller.isRunning ? (
          <PageBarAction
            place='heading'
            icon={IconX}
            label={t('actions.cancelBuild')}
            pending={controller.isCancelling}
            onClick={() => void controller.cancelBuild()}
          >
            <MutationButton
              type='button'
              variant='outline'
              pending={controller.isCancelling}
              pendingLabel={t('actions.cancelling')}
              onClick={() => void controller.cancelBuild()}
            >
              {t('actions.cancelBuild')}
            </MutationButton>
          </PageBarAction>
        ) : (
          <PageBarAction
            place='heading'
            icon={IconHammer}
            label={t('actions.buildImage')}
            accent
            pending={controller.isStarting}
            disabled={blocked}
            onClick={() => void controller.startBuild()}
          >
            <MutationButton
              type='button'
              pending={controller.isStarting}
              pendingLabel={t('actions.startingBuild')}
              disabled={blocked}
              onClick={() => void controller.startBuild()}
            >
              <IconHammer className='size-4' /> {t('actions.buildImage')}
            </MutationButton>
          </PageBarAction>
        )
      }
    >
      {!loading && !controller.isRunning && !resources.canBuild ? (
        <Notice
          tone='warning'
          title={t('gappsConfiguration.requirementsNotMet')}
        >
          <ul className='grid gap-1 text-foreground-muted'>
            {resources.messages.map(message => (
              <li key={message}>{message}</li>
            ))}
          </ul>
        </Notice>
      ) : null}
      {controller.activeJob && !controller.isStarting ? (
        <>
          {controller.isRunning ? (
            <details className='group min-w-0 border-y border-surface-border/50'>
              <summary className='flex min-h-12 cursor-pointer flex-wrap items-center gap-2 py-2 text-sm'>
                <span className='mr-auto break-all font-mono'>{controller.activeJob.targetImage}</span>
                {t('activeGapps.configuration')} <IconChevronDown className='size-4 group-open:rotate-180' />
              </summary>
              <div className='grid gap-2 pb-4 text-sm text-foreground-muted [overflow-wrap:anywhere]'>
                <p>{t('activeGapps.baseImage', { image: controller.activeJob.baseImage })}</p>
                {controller.activeJob.workflow && (
                  <p>{t('activeGapps.source', { name: controller.activeJob.workflow.sourceName })}</p>
                )}
                {controller.activeJob.mindTheGappsRevision && (
                  <p>{t('activeGapps.revision', { revision: controller.activeJob.mindTheGappsRevision })}</p>
                )}
              </div>
            </details>
          ) : (
            <GappsBuildConfiguration
              controller={controller}
              resources={resources}
            />
          )}
          <GappsBuildProgress controller={controller} />
        </>
      ) : (
        <ImageBuilderColumns
          configuration={
            <GappsBuildConfiguration
              controller={controller}
              resources={resources}
              loading={loading}
            />
          }
          workspace={
            <GappsBuildProgress
              controller={controller}
              loading={loading}
            />
          }
        />
      )}
    </ImageBuilderLayout>
  )
}

export const RuntimeGappsImageBuilderPageClient = (props: GappsBuilderProps) => {
  const controller = useGappsBuildController(props)
  return (
    <GappsBuilderContent
      controller={controller}
      resources={props.presetResponse.resources}
    />
  )
}

const noop = () => undefined
const pendingController: GappsBuildController = {
  activeJob: null,
  androidVersion: '16',
  presets: [],
  createAppHref: pagePath('/machines/new/android'),
  isClearing: false,
  isCancelling: false,
  isRunning: false,
  isStarting: false,
  isSettingDefault: false,
  preset: undefined,
  targetImage: '',
  targetImageError: undefined,
  cancelBuild: () => Promise.resolve(),
  clearCache: () => Promise.resolve(),
  selectVersion: noop,
  setAsDefault: () => Promise.resolve(),
  setTargetImage: noop,
  startBuild: () => Promise.resolve()
}
export const RuntimeGappsImageBuilderPageLoading = () => (
  <GappsBuilderContent
    controller={pendingController}
    loading
    resources={{
      canBuild: false,
      diskAvailableBytes: 0,
      memoryAvailableBytes: 0,
      cpuCount: 0,
      diskRequirementMet: false,
      memoryRequirementMet: false,
      cpuRecommendationMet: false,
      messages: []
    }}
  />
)
