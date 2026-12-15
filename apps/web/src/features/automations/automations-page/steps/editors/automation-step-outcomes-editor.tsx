'use client'

import { useId, useState } from 'react'
import {
  AUTOMATION_STEP_TIMEOUT_MAX_MS,
  AUTOMATION_STEP_TIMEOUT_MIN_MS,
  type AutomationStepOutcomeKey
} from '@rebroid/core/automation/definition'
import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { NumericUnitInput } from '@/components/ui/numeric-unit-input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { withOutcome } from '../canvas/workflow-canvas-branches'
import type { AutomationActionStepForm, AutomationStepOutcomeForm } from '../../editor/builder-utils'

type OutcomeChoice = 'default' | 'continue' | 'steps' | 'stop' | 'fail'

const outcomeRows: AutomationStepOutcomeKey[] = ['onSuccess', 'onFailure', 'onTimeout']

const choiceKeys = {
  continue: 'continue',
  steps: 'runSteps',
  stop: 'stop',
  fail: 'fail'
} as const satisfies Record<Exclude<OutcomeChoice, 'default'>, string>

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
  const t = useTranslations('automationSteps.outcomes')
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
        t('timeLimitRange', {
          min: AUTOMATION_STEP_TIMEOUT_MIN_MS / 1000,
          max: AUTOMATION_STEP_TIMEOUT_MAX_MS / 1000
        })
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
          {t('title')}
        </h3>
        <p className='text-xs text-foreground-muted'>{t('description')}</p>
      </div>
      <FormField
        controlId={`${id}-timeout`}
        label={t('timeLimit')}
        layout='vertical'
        hint={t('timeLimitHint')}
        error={timeoutError}
      >
        <NumericUnitInput
          id={`${id}-timeout`}
          unit={t('seconds')}
          inputMode='decimal'
          placeholder={t('noLimit')}
          value={timeoutText}
          aria-invalid={timeoutError ? true : undefined}
          onChange={event => setTimeoutText(event.target.value)}
          onBlur={event => commitTimeout(event.target.value)}
        />
      </FormField>
      {outcomeRows.map(row => {
        const current = choiceOf(step.outcomes?.[row])
        return (
          <FormField
            key={row}
            controlId={`${id}-${row}`}
            label={t(`when.${row}`)}
            layout='vertical'
          >
            <Select
              value={current}
              onValueChange={value => onChange(withOutcome(step, row, outcomeOf(value)))}
            >
              <SelectTrigger
                id={`${id}-${row}`}
                className='w-full'
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value='default'>{t(`default.${row}`)}</SelectItem>
                {(Object.keys(choiceKeys) as Array<keyof typeof choiceKeys>).map(choice => (
                  <SelectItem
                    key={choice}
                    value={choice}
                  >
                    {t(`choice.${choiceKeys[choice]}`)}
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
