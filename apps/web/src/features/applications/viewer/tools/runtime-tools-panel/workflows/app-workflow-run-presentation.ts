import { isActiveRunStatus } from '@/shared/model/automation-run-status'
import type { ViewerTranslator } from '@/features/applications/viewer/viewer-translator'
import type { ApplicationWorkflowRun } from '@/shared/contracts/application-workflow-history'
import type { AutomationRunTrigger } from '@/shared/contracts/automation'

export type WorkflowTranslator = ViewerTranslator<'viewer.workflows'>

export const workflowRunTriggerLabels = (t: WorkflowTranslator): Record<AutomationRunTrigger, string> => ({
  webhook: t('trigger.webhook'),
  api: t('trigger.api'),
  manual: t('trigger.manual'),
  schedule: t('trigger.schedule')
})

export const workflowRunDuration = (startedAt: string | null, completedAt: string | null) => {
  if (!startedAt || !completedAt) return '—'
  const milliseconds = Date.parse(completedAt) - Date.parse(startedAt)
  if (!Number.isFinite(milliseconds) || milliseconds < 0) return '—'
  if (milliseconds < 1000) return '<1 s'
  const seconds = Math.floor(milliseconds / 1000)
  if (seconds < 60) return `${seconds} s`
  return `${Math.floor(seconds / 60)} m ${seconds % 60} s`
}

type TimedRun = { status: string; startedAt: string | null; completedAt: string | null }
type StepResult = ApplicationWorkflowRun['stepResults'][number]

const elapsedMs = (startedAt: string | null | undefined, completedAt: string | null | undefined) => {
  if (!startedAt || !completedAt) return null
  const milliseconds = Date.parse(completedAt) - Date.parse(startedAt)
  return Number.isFinite(milliseconds) && milliseconds >= 0 ? milliseconds : null
}

/** A short duration with a decimal under ten seconds, where step timings differ the most. */
export const formatElapsed = (milliseconds: number | null) => {
  if (milliseconds === null) return '—'
  if (milliseconds < 100) return `${Math.round(milliseconds)} ms`
  if (milliseconds < 10_000) return `${(milliseconds / 1000).toFixed(1)} s`
  const seconds = Math.round(milliseconds / 1000)
  if (seconds < 60) return `${seconds} s`
  return `${Math.floor(seconds / 60)} m ${seconds % 60} s`
}

const median = (values: number[]) => {
  if (!values.length) return null
  const sorted = values.toSorted((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

/** How this run's time compares with the usual time of the other finished runs. */
const paceLabel = (run: TimedRun, others: TimedRun[], t: WorkflowTranslator) => {
  const duration = elapsedMs(run.startedAt, run.completedAt)
  const usual = median(
    others
      .filter(item => item.status === 'success')
      .map(item => elapsedMs(item.startedAt, item.completedAt))
      .filter(value => value !== null)
  )
  if (duration === null || usual === null || usual < 500) return null
  if (duration > usual * 1.5) return t('outcome.slowerThanUsual', { usual: formatElapsed(usual) })
  if (duration < usual * 0.67) return t('outcome.fasterThanUsual', { usual: formatElapsed(usual) })
  return t('outcome.aboutAsFast')
}

export type RunOutcome = { headline: string; detail: string | null; failedIndex: number }

export const workflowRunOutcome = (
  run: ApplicationWorkflowRun,
  recent: TimedRun[],
  t: WorkflowTranslator
): RunOutcome => {
  const steps = run.stepResults
  const failedIndex = steps.findIndex(step => step.status === 'failed')
  const passed = steps.filter(step => step.status === 'success').length
  const duration = formatElapsed(elapsedMs(run.startedAt, run.completedAt))
  const stepsWord = (count: number) => t('outcome.steps', { count })
  if (run.status === 'success') {
    const pace = paceLabel(run, recent, t)
    return {
      headline: steps.length
        ? t('outcome.allPassed', { steps: stepsWord(steps.length), duration })
        : t('outcome.finishedIn', { duration }),
      detail: pace ? pace.charAt(0).toUpperCase() + pace.slice(1) : null,
      failedIndex
    }
  }
  if (run.status === 'failed') {
    if (failedIndex === -1) return { headline: t('outcome.failedBeforeFirst'), detail: null, failedIndex }
    return {
      headline: t('outcome.failedAtStep', { step: failedIndex + 1 }),
      detail: t('outcome.passedStoppedAfter', { passed: stepsWord(passed), duration }),
      failedIndex
    }
  }
  if (run.status === 'canceled') {
    return {
      headline: steps.length ? t('outcome.stoppedAfterStep', { count: steps.length }) : t('outcome.stoppedBeforeFirst'),
      detail: steps.length ? t('outcome.passed', { passed: stepsWord(passed) }) : null,
      failedIndex
    }
  }
  return {
    headline: steps.length ? t('outcome.doneSoFar', { steps: stepsWord(steps.length) }) : t('outcome.starting'),
    detail: null,
    failedIndex
  }
}

/** One line on the workflow's recent runs on this device, newest first. */
export const recentRunsLabel = (runs: (TimedRun & { id: string })[], currentId: string, t: WorkflowTranslator) => {
  const finished = runs.filter(run => !isActiveRunStatus(run.status))
  if (finished.length < 2) return null
  const current = finished.findIndex(run => run.id === currentId)
  if (current !== -1 && finished[current].status === 'failed') {
    const earlier = finished.slice(current + 1)
    const streak = earlier.findIndex(run => run.status !== 'success')
    const passes = streak === -1 ? earlier.length : streak
    if (passes >= 2) return t('outcome.firstFailureAfter', { passes })
  }
  const passed = finished.filter(run => run.status === 'success').length
  const usual = median(finished.map(run => elapsedMs(run.startedAt, run.completedAt)).filter(value => value !== null))
  const summary = t('outcome.passedOfTotal', { passed, total: finished.length })
  return usual === null ? summary : `${summary}${t('outcome.median', { duration: formatElapsed(usual) })}`
}

export const stepElapsed = (step: StepResult) => formatElapsed(elapsedMs(step.startedAt, step.completedAt))
