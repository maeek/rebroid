import { stringify } from 'yaml'
import { formatDuration } from '@/lib/format-duration'
import type { AutomationRun } from '@/shared/contracts/automation'
import type { ViewerPoint } from '@/shared/model/viewer-point-hint'

export type TriedStep = {
  id: string
  uses: string
  label: string
  summary: string
  input: Record<string, unknown>
  run: AutomationRun | null
  error?: string
}

const terminalStatuses = new Set(['success', 'failed', 'canceled'])

export const isFinishedStepRun = (run: AutomationRun) => terminalStatuses.has(run.status)

export const stepRunDurationMs = (run: AutomationRun | null) => {
  const step = run?.stepResults[0]
  const started = step?.startedAt ?? run?.startedAt
  const completed = step?.completedAt ?? run?.completedAt
  if (!started || !completed) return null
  return Math.max(0, Date.parse(completed) - Date.parse(started))
}

export const formatStepDuration = (ms: number | null) => {
  if (ms === null) return '—'
  return formatDuration(ms, { roundMilliseconds: false, wholeSecondsFrom: 10_000 })
}

/** How the tried step ended, from the run's own step result when it has one. */
export const triedStepOutcome = (step: TriedStep): { tone: 'success' | 'danger' | 'neutral'; label: string } => {
  if (step.error) return { tone: 'danger', label: 'Not started' }
  if (!step.run || !isFinishedStepRun(step.run)) return { tone: 'neutral', label: 'Running' }
  const result = step.run.stepResults[0]
  if (step.run.status === 'canceled') return { tone: 'neutral', label: 'Canceled' }
  if (step.run.status === 'success' && result?.status !== 'failed') return { tone: 'success', label: 'Passed' }
  return { tone: 'danger', label: 'Failed' }
}

export const triedStepDetail = (step: TriedStep) => {
  if (step.error) return step.error
  const result = step.run?.stepResults[0]
  if (result?.error) return result.error
  if (step.run?.error) return step.run.error
  const output = result?.output
  if (output && Object.keys(output).length > 0) {
    return Object.entries(output)
      .slice(0, 3)
      .map(([key, value]) => `${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`)
      .join(' · ')
  }
  return ''
}

type WorkflowStepDraft = Pick<TriedStep, 'uses' | 'input'>

const workflowSteps = (steps: WorkflowStepDraft[]) =>
  steps.map((step, index) => ({ id: `step-${index + 1}`, uses: step.uses, with: step.input }))

/** The steps as the `steps:` list of a workflow, in their order. */
export const triedStepsYaml = (steps: WorkflowStepDraft[]) => stringify({ steps: workflowSteps(steps) })

export const triedStepsWorkflowYaml = (steps: WorkflowStepDraft[], name = 'Tried steps') =>
  stringify({
    apiVersion: 'rebroid.io/automation/v2',
    kind: 'AndroidAutomation',
    metadata: { name },
    spec: { steps: workflowSteps(steps) }
  })

const unit = (value: unknown) => (typeof value === 'number' && value >= 0 && value <= 1 ? value : null)

/** The point a step acts on, for steps that act on one screen position given as fractions. */
export const stepPoint = (uses: string, input: Record<string, unknown>): ViewerPoint | null => {
  if (uses !== 'android.tapNormalized') return null
  const x = unit(input.x)
  const y = unit(input.y)
  return x === null || y === null ? null : { x, y }
}

export const stepTakesPoint = (uses: string) => uses === 'android.tapNormalized'
