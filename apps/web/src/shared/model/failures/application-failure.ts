import { getAppStatusLabel } from '@/shared/model/applications/app-status-label'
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

const operations: Record<ApplicationFailureOperation, { label: string; verb: string; progressive: string }> = {
  provision: { label: 'Setup', verb: 'set up the app', progressive: 'setting up' },
  start: { label: 'Start', verb: 'start the app', progressive: 'starting' },
  install_apk: { label: 'APK install', verb: 'install the APK', progressive: 'installing its APK' },
  stop: { label: 'Stop', verb: 'stop the app', progressive: 'stopping' },
  remove: { label: 'Removal', verb: 'remove the app', progressive: 'being removed' },
  recreate: { label: 'Runtime recreation', verb: 'recreate the runtime', progressive: 'recreating its runtime' },
  runtime: { label: 'Running', verb: 'keep the app running', progressive: 'running' }
}

export const failureOperationLabel = (operation: ApplicationFailureOperation) => operations[operation].label

const stageLabels: Partial<Record<AndroidApplicationLifecycleStage, string>> = {
  ready: 'Ready',
  stopping: 'Stopping',
  stopped: 'Stopped',
  removing: 'Removing',
  removed: 'Removed',
  error: 'Already failed'
}

export const failureStageLabel = (stage: AndroidApplicationLifecycleStage) =>
  stageLabels[stage] ?? getAppStatusLabel('provisioning', stage)

const codeLabels: Record<ApplicationFailureCode, string> = {
  container_command_failed: 'Setup command failed',
  container_exited: 'Container exited',
  container_oom_killed: 'Out of memory',
  container_missing: 'Container missing',
  startup_command_finished: 'Command finished immediately',
  container_engine_unavailable: 'Container engine unavailable',
  operation_timed_out: 'Timed out',
  lifecycle_interrupted: 'Interrupted by a restart',
  cleanup_failed: 'Cleanup failed',
  runtime_image_missing: 'Runtime image missing',
  unknown: 'Unrecognized failure'
}

export const failureCodeLabel = (code: ApplicationFailureCode) => codeLabels[code]

/** The usual recovery for an operation that can be repeated as is. */
const retryActions = (failure: AndroidApplicationFailure): ApplicationFailureAction[] => {
  if (!failure.retryable) return []
  if (failure.operation === 'install_apk') return ['open_configuration']
  if (failure.operation === 'remove') return []
  return ['start']
}

const startAgain = (operation: ApplicationFailureOperation) =>
  operation === 'install_apk' ? 'Choose the APK again in Configuration.' : 'Start the app again.'

type Presenter = (failure: AndroidApplicationFailure, context: FailureContext) => ApplicationFailurePresentation

const presenters: Record<ApplicationFailureCode, Presenter> = {
  container_oom_killed: failure => ({
    title: 'App stopped: out of memory',
    description:
      'The host ran out of memory for this app. Raise its memory limit or free memory on the host, then start it again.',
    actions: [...retryActions(failure), 'edit_resources']
  }),
  startup_command_finished: (_failure, { hasContainerCommand }) => ({
    title: 'App stopped right after starting',
    description: hasContainerCommand
      ? 'The container command finished immediately. Managed apps need a long-running primary process. Change the runtime arguments, then start the app again.'
      : 'The runtime image finished its default command immediately. Plain images such as ubuntu need a long-running command like "sleep infinity". Add runtime arguments, then start the app again.',
    actions: ['edit_runtime']
  }),
  container_missing: failure => ({
    title: 'App container is missing',
    description: 'The container was removed outside Rebroid. Start the app to create a fresh one.',
    actions: retryActions(failure)
  }),
  container_exited: failure => ({
    title: failure.operation === 'runtime' ? 'App stopped unexpectedly' : 'App stopped while starting',
    description:
      failure.operation === 'runtime'
        ? 'The container exited while the app was running. Start it again, and check the logs if it keeps stopping.'
        : 'The container exited before Android finished booting. Check the logs for the cause, then start the app again.',
    actions: retryActions(failure)
  }),
  container_command_failed: failure => ({
    title: 'App setup failed',
    description:
      'A setup command inside the container failed. Check the runtime image and arguments, and the logs for the failing command.',
    actions: [...retryActions(failure), 'edit_runtime']
  }),
  container_engine_unavailable: failure => ({
    title: 'Container engine is unavailable',
    description:
      'Rebroid could not reach Docker or Podman. ' +
      `Ask a platform administrator to check the container engine, then ${operations[failure.operation].verb} again.`,
    actions: retryActions(failure)
  }),
  operation_timed_out: failure => ({
    title: `Could not ${operations[failure.operation].verb} in time`,
    description:
      `The operation did not finish before its deadline. ${startAgain(failure.operation)} ` +
      'If it keeps timing out, check the host load and the logs.',
    actions: retryActions(failure)
  }),
  lifecycle_interrupted: failure => ({
    title: `${operations[failure.operation].label} was interrupted`,
    description: [
      `Rebroid restarted while this app was ${operations[failure.operation].progressive}.`,
      startAgain(failure.operation)
    ].join(' '),
    actions: retryActions(failure)
  }),
  cleanup_failed: failure => ({
    title:
      failure.operation === 'remove'
        ? 'Removal paused'
        : `${operations[failure.operation].label} did not finish cleanly`,
    description:
      failure.operation === 'remove'
        ? 'Rebroid could not remove all of this app’s resources. It tries again after a restart.'
        : 'The app stopped, but its runtime could not be cleaned up. Start the app again to replace the runtime.',
    actions: retryActions(failure)
  }),
  runtime_image_missing: failure => ({
    title: 'Runtime image needs a rebuild',
    description:
      'This app was restored from a backup, but its runtime image is not on this host. ' +
      'Ask a platform administrator to rebuild it in Images, or choose another image, then start the app.',
    actions: [...retryActions(failure), 'edit_runtime']
  }),
  unknown: failure => ({
    title: `Could not ${operations[failure.operation].verb}`,
    description: [
      'Rebroid did not recognize the cause.',
      startAgain(failure.operation),
      'If it fails again, check the logs.'
    ].join(' '),
    actions: retryActions(failure)
  })
}

const unrecordedFailure: ApplicationFailurePresentation = {
  title: 'App needs attention',
  description: 'Rebroid did not record the cause of this failure. Start the app again, or check the logs.',
  actions: ['start']
}

export const presentApplicationFailure = (
  failure: AndroidApplicationFailure | null | undefined,
  context: FailureContext = {}
): ApplicationFailurePresentation => (failure ? presenters[failure.code](failure, context) : unrecordedFailure)
