'use client'

import { type ReactNode } from 'react'
import { afterRunOf, tellMeOf } from '@rebroid/core/automation/end-settings'
import { useTranslations } from 'next-intl'
import { WORKFLOW_START_KEY } from '../shared/automation-step-selection'
import { parseStepInput } from '../shared/automation-step-utils'
import { visitBindings } from '../shared/step-bindings'
import { useWorkflowSettings } from '../shared/workflow-settings-context'
import { visitSteps } from '../tree/automation-step-tree'
import type { AutomationActionStepForm, AutomationStepForm } from '../../editor/step-form'
import type { WorkflowCommand } from '@/shared/contracts/workflow-steps'

const sendMessage = 'rebroid.notification.send'

/** The step whose result this step deletes, when the setting After the run of that step says so. */
const creatorOf = (
  step: AutomationActionStepForm,
  rootSteps: AutomationStepForm[],
  commandByUses: ReadonlyMap<string, WorkflowCommand>
) => {
  const named = new Set<string>()
  visitBindings(parseStepInput(step), binding => {
    if (binding.kind === 'ref' && binding.ref.source === 'stepOutput') named.add(binding.ref.stepId)
  })
  let creator: { id: string; step: AutomationActionStepForm } | undefined
  visitSteps(rootSteps, (candidate, id) => {
    if (candidate.kind !== 'action' || !named.has(id)) return
    if (commandByUses.get(candidate.uses)?.management?.creates?.undo?.uses === step.uses)
      creator ??= { id, step: candidate }
  })
  return creator
}

/** Says which setting wrote a step at the end, and leads to it. */
export function WrittenStepNote({
  step,
  rootSteps,
  commandByUses,
  titleOf,
  onSelectStep
}: {
  step: AutomationActionStepForm
  rootSteps: AutomationStepForm[]
  commandByUses: ReadonlyMap<string, WorkflowCommand>
  titleOf: (step: AutomationStepForm) => string
  onSelectStep: (stepKey: string) => void
}) {
  const t = useTranslations('automationSteps.inspector.written')
  const { definition } = useWorkflowSettings()
  if (!definition) return null
  const link = (stepKey: string) => (chunks: ReactNode) => (
    <button
      type='button'
      className='rounded-control text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
      onClick={() => onSelectStep(stepKey)}
    >
      {chunks}
    </button>
  )
  const note = (content: ReactNode) => <p className='text-sm text-pretty text-foreground-muted'>{content}</p>
  if (step.uses === sendMessage) {
    const { when } = tellMeOf(definition)
    return when === 'failed' || when === 'always' ? note(t.rich('tellMe', { link: link(WORKFLOW_START_KEY) })) : null
  }
  const creator = creatorOf(step, rootSteps, commandByUses)
  const setting = creator && afterRunOf(definition, creator.id)
  if (!creator || (setting !== 'delete' && setting !== 'delete-if-succeeded')) return null
  return note(t.rich('afterRun', { step: titleOf(creator.step), link: link(creator.step.clientKey) }))
}
