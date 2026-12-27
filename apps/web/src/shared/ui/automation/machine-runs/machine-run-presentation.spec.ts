import { createTranslator } from 'next-intl'
import { describe, expect, it } from 'vitest'
import { loadMessages } from '@/i18n/load-messages'
import { formatElapsed, recentRunsLabel, workflowRunOutcome, type WorkflowTranslator } from './machine-run-presentation'
import type { Locale } from '@/i18n/locales'
import type { ApplicationWorkflowRun } from '@/shared/contracts/application-workflow-history'

const translator = (locale: Locale) =>
  createTranslator({ locale, messages: loadMessages(locale), namespace: 'sharedUi.machineRuns' }) as WorkflowTranslator

const t = translator('en')

const at = (seconds: number) => new Date(Date.UTC(2026, 11, 14, 10, 0, 0) + seconds * 1000).toISOString()
const timed = (id: string, status: string, seconds: number) => ({
  id,
  status,
  startedAt: at(0),
  completedAt: at(seconds)
})
const step = (status: 'success' | 'failed' | 'skipped', from: number, to: number, error?: string) => ({
  stepId: `step-${from}`,
  uses: 'android.tapText',
  status,
  startedAt: at(from),
  completedAt: at(to),
  output: null,
  error: error ?? null
})
const run = (patch: Partial<ApplicationWorkflowRun>): ApplicationWorkflowRun =>
  ({
    id: 'current',
    automationId: 'workflow',
    status: 'success',
    startedAt: at(0),
    completedAt: at(2.1),
    stepResults: [],
    ...patch
  }) as ApplicationWorkflowRun

describe('workflow run outcome', () => {
  it('sums up a passing run and compares it with the usual time', () => {
    const outcome = workflowRunOutcome(
      run({ stepResults: [step('success', 0, 1), step('success', 1, 2)] }),
      [timed('a', 'success', 2), timed('b', 'success', 2.2)],
      t
    )
    expect(outcome).toMatchObject({ headline: 'All 2 steps passed in 2.1 s', detail: 'About as fast as usual' })
  })

  it('names the step a failed run stopped at', () => {
    const outcome = workflowRunOutcome(
      run({
        status: 'failed',
        completedAt: at(10.4),
        stepResults: [step('success', 0, 0.4), step('failed', 0.4, 10.4, 'Not found')]
      }),
      [],
      t
    )
    expect(outcome).toEqual({
      headline: 'Failed at step 2',
      detail: '1 step passed · stopped after 10 s',
      failedIndex: 1
    })
  })

  it('formats step times precisely where they are short', () => {
    expect([formatElapsed(50), formatElapsed(800), formatElapsed(10_400), formatElapsed(75_000)]).toEqual([
      '50 ms',
      '800 ms',
      '10 s',
      '1 min'
    ])
  })
})

describe('recent runs label', () => {
  it('counts passes and the median time', () => {
    expect(recentRunsLabel([timed('a', 'success', 2), timed('b', 'failed', 4), timed('c', 'success', 1)], 'a', t)).toBe(
      '2 of 3 passed · median 2.0 s'
    )
  })

  it('calls out a first failure after a run of passes', () => {
    expect(
      recentRunsLabel(
        [timed('current', 'failed', 3), timed('a', 'success', 2), timed('b', 'success', 2), timed('c', 'failed', 2)],
        'current',
        t
      )
    ).toBe('First failure after 2 passes')
  })
})

describe('workflow run outcome in Polish', () => {
  it('uses the Polish plural form for step counts', () => {
    const pl = translator('pl')
    const stepsOf = (count: number) => Array.from({ length: count }, (_, index) => step('success', index, index + 1))
    expect(workflowRunOutcome(run({ stepResults: stepsOf(5) }), [], pl).headline).toBe(
      'Wszystkie 5 kroków zaliczone w 2.1 s'
    )
    expect(workflowRunOutcome(run({ stepResults: stepsOf(2) }), [], pl).headline).toBe(
      'Wszystkie 2 kroki zaliczone w 2.1 s'
    )
  })
})
