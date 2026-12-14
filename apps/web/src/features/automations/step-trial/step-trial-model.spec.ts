import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import {
  formatStepDuration,
  stepPoint,
  stepRunDurationMs,
  triedStepDetail,
  triedStepOutcome,
  triedStepsWorkflowYaml,
  triedStepsYaml,
  type TriedStep
} from './step-trial-model'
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
        uses: 'android.tapNormalized',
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
  uses: 'android.tapNormalized',
  label: 'Tap at a point',
  summary: '5% across, 5% down',
  input: { x: 0.05, y: 0.05 },
  run: run(),
  ...patch
})

describe('step trial model', () => {
  it('times the step itself and reports how it ended', () => {
    expect(stepRunDurationMs(run())).toBe(120)
    expect(formatStepDuration(120)).toBe('120 ms')
    expect(formatStepDuration(10_400)).toBe('10 s')
    expect(triedStepOutcome(tried())).toEqual({ tone: 'success', label: 'Passed' })
    expect(triedStepOutcome(tried({ run: { ...run(), status: 'running' } }))).toEqual({
      tone: 'neutral',
      label: 'Running'
    })
  })

  it('shows the step error, or why the step never started', () => {
    const failed = run({
      status: 'failed',
      stepResults: [{ ...run().stepResults[0], status: 'failed', error: 'Text "Sign in" not found.' }]
    })
    expect(triedStepOutcome(tried({ run: failed }))).toEqual({ tone: 'danger', label: 'Failed' })
    expect(triedStepDetail(tried({ run: failed }))).toBe('Text "Sign in" not found.')
    expect(triedStepOutcome(tried({ run: null, error: 'Start the device first.' }))).toEqual({
      tone: 'danger',
      label: 'Not started'
    })
  })

  it('writes the tried steps as workflow steps in the order they ran', () => {
    const steps = [tried({ uses: 'android.waitForText', input: { text: 'Menu' } }), tried()]
    expect(parse(triedStepsYaml(steps))).toEqual({
      steps: [
        { id: 'step-1', uses: 'android.waitForText', with: { text: 'Menu' } },
        { id: 'step-2', uses: 'android.tapNormalized', with: { x: 0.05, y: 0.05 } }
      ]
    })
    expect(parse(triedStepsWorkflowYaml(steps))).toMatchObject({
      apiVersion: 'rebroid.io/automation/v2',
      kind: 'AndroidAutomation',
      spec: { steps: [{ id: 'step-1' }, { id: 'step-2' }] }
    })
  })

  it('finds the screen point of a normalized tap only', () => {
    expect(stepPoint('android.tapNormalized', { x: 0.05, y: 0.5 })).toEqual({ x: 0.05, y: 0.5 })
    expect(stepPoint('android.tapNormalized', { x: 2, y: 0.5 })).toBeNull()
    expect(stepPoint('android.tap', { x: 54, y: 117 })).toBeNull()
  })
})
