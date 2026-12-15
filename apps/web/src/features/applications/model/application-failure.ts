import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { getAppStatusLabel } from '@/shared/model/applications/app-status-label'
import { useAppStatusLabel } from '@/shared/ui/app-icon/use-app-status-label'
import type {
  AndroidApplicationFailure,
  AndroidApplicationLifecycleStage,
  ApplicationFailureCode,
  ApplicationFailureOperation
} from '@/shared/contracts/application'

/** Recovery the console can offer next to a failure, most useful first. */
export type ApplicationFailureAction = 'start' | 'edit_runtime' | 'edit_resources' | 'open_configuration'

export type ApplicationFailurePresentation = {
  title: string
  description: string
  actions: ApplicationFailureAction[]
}

type FailureContext = {
  /** Whether the app has its own container command, rather than the image default. */
  hasContainerCommand?: boolean
}

export type ApplicationFailureTranslator = ReturnType<typeof useTranslations<'applications.model.failure'>>

export const failureOperationLabel = (t: ApplicationFailureTranslator, operation: ApplicationFailureOperation) =>
  t(`operation.${operation}`)

const labelledStages = ['ready', 'stopping', 'stopped', 'removing', 'removed', 'error'] as const
type LabelledStage = (typeof labelledStages)[number]
const isLabelledStage = (stage: AndroidApplicationLifecycleStage): stage is LabelledStage =>
  (labelledStages as readonly string[]).includes(stage)

/** `appStatusLabel` names a provisioning stage; it defaults to the English state label. */
export const failureStageLabel = (
  t: ApplicationFailureTranslator,
  stage: AndroidApplicationLifecycleStage,
  appStatusLabel: typeof getAppStatusLabel = getAppStatusLabel
) => (isLabelledStage(stage) ? t(`stage.${stage}`) : appStatusLabel('provisioning', stage))

export const failureCodeLabel = (t: ApplicationFailureTranslator, code: ApplicationFailureCode) => t(`code.${code}`)

/** The usual recovery for an operation that can be repeated as is. */
const retryActions = (failure: AndroidApplicationFailure): ApplicationFailureAction[] => {
  if (!failure.retryable) return []
  if (failure.operation === 'install_apk') return ['open_configuration']
  if (failure.operation === 'remove') return []
  return ['start']
}

const startAgain = (t: ApplicationFailureTranslator, operation: ApplicationFailureOperation) =>
  operation === 'install_apk' ? t('chooseApkAgain') : t('startAgain')

type Presenter = (
  t: ApplicationFailureTranslator,
  failure: AndroidApplicationFailure,
  context: FailureContext
) => ApplicationFailurePresentation

const presenters: Record<ApplicationFailureCode, Presenter> = {
  container_oom_killed: (t, failure) => ({
    title: t('outOfMemory.title'),
    description: t('outOfMemory.description'),
    actions: [...retryActions(failure), 'edit_resources']
  }),
  startup_command_finished: (t, _failure, { hasContainerCommand }) => ({
    title: t('startupFinished.title'),
    description: hasContainerCommand ? t('startupFinished.withCommand') : t('startupFinished.withoutCommand'),
    actions: ['edit_runtime']
  }),
  container_missing: (t, failure) => ({
    title: t('containerMissing.title'),
    description: t('containerMissing.description'),
    actions: retryActions(failure)
  }),
  container_exited: (t, failure) => ({
    title: failure.operation === 'runtime' ? t('exitedRunning.title') : t('exitedStarting.title'),
    description: failure.operation === 'runtime' ? t('exitedRunning.description') : t('exitedStarting.description'),
    actions: retryActions(failure)
  }),
  container_command_failed: (t, failure) => ({
    title: t('commandFailed.title'),
    description: t('commandFailed.description'),
    actions: [...retryActions(failure), 'edit_runtime']
  }),
  container_engine_unavailable: (t, failure) => ({
    title: t('engineUnavailable.title'),
    description: t(`engineUnavailable.description.${failure.operation}`),
    actions: retryActions(failure)
  }),
  operation_timed_out: (t, failure) => ({
    title: t(`timedOut.title.${failure.operation}`),
    description: t('timedOut.description', { startAgain: startAgain(t, failure.operation) }),
    actions: retryActions(failure)
  }),
  lifecycle_interrupted: (t, failure) => ({
    title: t(`interrupted.title.${failure.operation}`),
    description: `${t(`interrupted.description.${failure.operation}`)} ${startAgain(t, failure.operation)}`,
    actions: retryActions(failure)
  }),
  cleanup_failed: (t, failure) => ({
    title: t(`cleanup.title.${failure.operation}`),
    description: failure.operation === 'remove' ? t('cleanup.removeDescription') : t('cleanup.description'),
    actions: retryActions(failure)
  }),
  runtime_image_missing: (t, failure) => ({
    title: t('imageMissing.title'),
    description: t('imageMissing.description'),
    actions: [...retryActions(failure), 'edit_runtime']
  }),
  unknown: (t, failure) => ({
    title: t(`unknown.title.${failure.operation}`),
    description: t('unknown.description', { startAgain: startAgain(t, failure.operation) }),
    actions: retryActions(failure)
  })
}

export const presentApplicationFailure = (
  t: ApplicationFailureTranslator,
  failure: AndroidApplicationFailure | null | undefined,
  context: FailureContext = {}
): ApplicationFailurePresentation =>
  failure
    ? presenters[failure.code](t, failure, context)
    : { title: t('unrecorded.title'), description: t('unrecorded.description'), actions: ['start'] }

/** The failure helpers bound to the active language. */
export const useApplicationFailureText = () => {
  const t = useTranslations('applications.model.failure')
  const appStatusLabel = useAppStatusLabel()
  return useMemo(
    () => ({
      present: (failure: AndroidApplicationFailure | null | undefined, context?: FailureContext) =>
        presentApplicationFailure(t, failure, context),
      operationLabel: (operation: ApplicationFailureOperation) => failureOperationLabel(t, operation),
      stageLabel: (stage: AndroidApplicationLifecycleStage) => failureStageLabel(t, stage, appStatusLabel),
      codeLabel: (code: ApplicationFailureCode) => failureCodeLabel(t, code)
    }),
    [t, appStatusLabel]
  )
}
