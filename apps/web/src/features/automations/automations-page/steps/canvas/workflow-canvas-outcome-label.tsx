'use client'

import { type CSSProperties } from 'react'
import { IconX } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { type AutomationStepOutcomeForm } from '../../editor/builder-utils'
import { useCanvasActions } from './workflow-canvas-actions'
import { type CanvasOutcome } from './workflow-canvas-model'
import styles from './workflow-canvas.module.css'
import type { AutomationStepOutcomeKey } from '@rebroid/core/automation/definition'

export const outcomeKeys: Record<CanvasOutcome, AutomationStepOutcomeKey> = {
  success: 'onSuccess',
  failure: 'onFailure',
  timeout: 'onTimeout'
}

const outcomeChoices: Array<[key: 'continue' | 'runSteps' | 'stop' | 'fail', value: AutomationStepOutcomeForm]> = [
  ['continue', 'continue'],
  ['runSteps', { steps: [] }],
  ['stop', 'stop'],
  ['fail', 'fail']
]

const sameOutcome = (a: AutomationStepOutcomeForm | undefined, b: AutomationStepOutcomeForm) =>
  typeof a === 'object' && a !== null ? typeof b === 'object' : a === b

/** The label on an outcome connection; it opens a menu that changes what the outcome does. */
export function OutcomeLabel({
  stepKey,
  outcome,
  label,
  current,
  style
}: {
  stepKey: string
  outcome: CanvasOutcome
  label: string
  current: AutomationStepOutcomeForm | undefined
  style: CSSProperties
}) {
  const t = useTranslations('automationSteps.outcomes')
  const actions = useCanvasActions()
  const key = outcomeKeys[outcome]
  return (
    <div style={style}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type='button'
            aria-label={t('change', { outcome: label })}
            className={cn(
              'nopan nodrag max-w-40 truncate rounded-full border bg-background px-2.5 py-0.5 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              styles[`label-${outcome}`]
            )}
          >
            {label}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align='start'
          className='min-w-48 p-2'
        >
          {outcomeChoices.map(([choice, value]) => (
            <DropdownMenuItem
              key={choice}
              className='gap-2 px-3 py-2'
              disabled={sameOutcome(current ?? (outcome === 'success' ? 'continue' : undefined), value)}
              onSelect={() => actions.setOutcome(stepKey, key, value)}
            >
              {t(`choice.${choice}`)}
            </DropdownMenuItem>
          ))}
          {outcome !== 'success' ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className='gap-2 px-3 py-2'
                onSelect={() => actions.setOutcome(stepKey, key, undefined)}
              >
                <IconX className='size-4' />
                {t('removePath')}
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
