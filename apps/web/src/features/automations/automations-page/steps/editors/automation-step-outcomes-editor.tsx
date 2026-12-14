'use client'

import { useId, useState } from 'react'
import {
  AUTOMATION_STEP_TIMEOUT_MAX_MS,
  AUTOMATION_STEP_TIMEOUT_MIN_MS,
  type AutomationStepOutcomeKey
} from '@rebroid/core/automation/definition'
import { FormField } from '@/components/ui/form-field'
import { NumericUnitInput } from '@/components/ui/numeric-unit-input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { withOutcome } from '../canvas/workflow-canvas-branches'
import type { AutomationActionStepForm, AutomationStepOutcomeForm } from '../../editor/builder-utils'

type OutcomeChoice = 'default' | 'continue' | 'steps' | 'stop' | 'fail'

const outcomeRows: Array<{ key: AutomationStepOutcomeKey; label: string; defaultLabel: string }> = [
  { key: 'onSuccess', label: 'When it succeeds', defaultLabel: 'Continue to the next step' },
  { key: 'onFailure', label: 'When it fails', defaultLabel: 'Fail the run' },
  { key: 'onTimeout', label: 'When it times out', defaultLabel: 'Same as when it fails' }
]

const choiceLabels: Record<Exclude<OutcomeChoice, 'default'>, string> = {
  continue: 'Continue to the next step',
  steps: 'Run steps, then continue',
  stop: 'Stop the run',
  fail: 'Fail the run'
}

const choiceOf = (outcome: AutomationStepOutcomeForm | undefined): OutcomeChoice => {
  if (outcome === undefined) return 'default'
  return typeof outcome === 'object' ? 'steps' : outcome
}

const outcomeOf = (choice: OutcomeChoice): AutomationStepOutcomeForm | undefined => {
  if (choice === 'default') return undefined
  return choice === 'steps' ? { steps: [] } : choice
}

const secondsLabel = (timeoutMs: number | undefined) => (timeoutMs === undefined ? '' : String(timeoutMs / 1000))

/** What happens after the step succeeds, fails or times out, and how long it may take. */
export function AutomationStepOutcomesEditor({
  step,
  onChange
}: {
  step: AutomationActionStepForm
  onChange: (step: AutomationActionStepForm) => void
}) {
  const id = useId()
  const [timeoutText, setTimeoutText] = useState(() => secondsLabel(step.timeoutMs))
  const [timeoutError, setTimeoutError] = useState<string | null>(null)

  const commitTimeout = (text: string) => {
    const trimmed = text.trim()
    if (!trimmed) {
      setTimeoutError(null)
      const next = { ...step }
      delete next.timeoutMs
      onChange(next)
      return
    }
    const timeoutMs = Math.round(Number(trimmed) * 1000)
    if (
      !Number.isFinite(timeoutMs) ||
      timeoutMs < AUTOMATION_STEP_TIMEOUT_MIN_MS ||
      timeoutMs > AUTOMATION_STEP_TIMEOUT_MAX_MS
    ) {
      setTimeoutError(
        `Enter ${AUTOMATION_STEP_TIMEOUT_MIN_MS / 1000} to ${AUTOMATION_STEP_TIMEOUT_MAX_MS / 1000} seconds.`
      )
      return
    }
    setTimeoutError(null)
    onChange({ ...step, timeoutMs })
  }

  return (
    <section
      aria-labelledby={`${id}-title`}
      className='grid gap-4 border-t border-surface-border/60 pt-4'
    >
      <div className='grid gap-1'>
        <h3
          id={`${id}-title`}
          className='text-sm font-medium'
        >
          Outcomes
        </h3>
        <p className='text-xs text-foreground-muted'>
          A path runs its steps beside this step on the canvas, then the workflow continues. Until it has steps, the
          default applies.
        </p>
      </div>
      <FormField
        controlId={`${id}-timeout`}
        label='Time limit'
        layout='vertical'
        hint='Leave empty for no limit beyond the step’s own waits.'
        error={timeoutError}
      >
        <NumericUnitInput
          id={`${id}-timeout`}
          unit='seconds'
          inputMode='decimal'
          placeholder='No limit'
          value={timeoutText}
          aria-invalid={timeoutError ? true : undefined}
          onChange={event => setTimeoutText(event.target.value)}
          onBlur={event => commitTimeout(event.target.value)}
        />
      </FormField>
      {outcomeRows.map(row => {
        const current = choiceOf(step.outcomes?.[row.key])
        return (
          <FormField
            key={row.key}
            controlId={`${id}-${row.key}`}
            label={row.label}
            layout='vertical'
          >
            <Select
              value={current}
              onValueChange={value => onChange(withOutcome(step, row.key, outcomeOf(value)))}
            >
              <SelectTrigger
                id={`${id}-${row.key}`}
                className='w-full'
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value='default'>Default: {row.defaultLabel.toLowerCase()}</SelectItem>
                {(Object.keys(choiceLabels) as Array<keyof typeof choiceLabels>).map(choice => (
                  <SelectItem
                    key={choice}
                    value={choice}
                  >
                    {choiceLabels[choice]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
        )
      })}
    </section>
  )
}
