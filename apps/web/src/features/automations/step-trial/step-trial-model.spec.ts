import { describe, expect, it } from 'vitest'
import { stepRunDurationMs, triedStepDetail, triedStepOutcome, type TriedStep } from './step-trial-model'
import type { AutomationRun } from '@/shared/contracts/automation'

const run = (patch: Partial<AutomationRun> = {}): AutomationRun =>
  ({
    id: 'run-1',
    automationId: 'ephemeral-step-1',
    status: 'success',
    startedAt: '2026-12-14T10:00:00.000Z',
    completedAt: '2026-12-14T10:00:01.000Z',
    error: null,
    stepResults: [
      {
        stepId: 'step',
        uses: 'screen.tap',
        status: 'success',
        startedAt: '2026-12-14T10:00:00.100Z',
        completedAt: '2026-12-14T10:00:00.220Z',
        output: null
      }
    ],
    ...patch
  }) as AutomationRun

const tried = (patch: Partial<TriedStep> = {}): TriedStep => ({
  id: 'a',
  uses: 'screen.tap',
  label: 'Tap at a point',
  summary: '5% across, 5% down',
  input: { x: 0.05, y: 0.05 },
  run: run(),
  ...patch
})

describe('step trial model', () => {
  it('times the step itself and reports how it ended', () => {
    expect(stepRunDurationMs(run())).toBe(120)
    expect(triedStepOutcome(tried())).toEqual({ tone: 'success', status: 'passed' })
    expect(triedStepOutcome(tried({ run: { ...run(), status: 'running' } }))).toEqual({
      tone: 'neutral',
      status: 'running'
    })
  })

  it('shows the step error, or why the step never started', () => {
    const failed = run({
      status: 'failed',
      stepResults: [{ ...run().stepResults[0], status: 'failed', error: 'Text "Sign in" not found.' }]
    })
    expect(triedStepOutcome(tried({ run: failed }))).toEqual({ tone: 'danger', status: 'failed' })
    expect(triedStepDetail(tried({ run: failed }))).toBe('Text "Sign in" not found.')
    expect(triedStepOutcome(tried({ run: null, error: 'Start the device first.' }))).toEqual({
      tone: 'danger',
      status: 'notStarted'
    })
  })
})
