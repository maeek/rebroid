import { controlStepOutputs, forEachOutputs } from '@rebroid/core/automation/metadata'
import { useTranslations } from 'next-intl'
import { entriesOf, placeOf } from '../shared/step-values'
import type { AutomationStepForm } from '../../editor/step-form'
import type { AutomationCommand } from '@/shared/contracts/automation'
import type { AutomationCommandOutput } from '@rebroid/core/automation/definition'

/** What a step makes available to later steps, for the inspector's Output tab. */
export function AutomationStepOutputs({
  step,
  command,
  rootSteps,
  commandByUses
}: {
  step: AutomationStepForm
  command?: AutomationCommand
  rootSteps: AutomationStepForm[]
  commandByUses: ReadonlyMap<string, AutomationCommand>
}) {
  const t = useTranslations('automationSteps.outputs')
  const outputs = step.kind === 'action' ? (command?.outputs ?? []) : (controlStepOutputs[`flow.${step.kind}`] ?? [])
  const items = step.kind === 'repeat' && step.mode === 'forEach' ? step.forEach?.items : undefined
  const inside =
    items && forEachOutputs(entriesOf(items, placeOf(rootSteps, commandByUses, step.clientKey)?.values ?? new Map()))
  if (outputs.length === 0 && !inside) return <p className='text-sm text-foreground-muted'>{t('empty')}</p>
  return (
    <div className='grid gap-6'>
      {inside ? (
        <OutputList
          step={step}
          intro='introInside'
          outputs={inside}
        />
      ) : null}
      {outputs.length > 0 ? (
        <OutputList
          step={step}
          intro='intro'
          outputs={outputs}
        />
      ) : null}
    </div>
  )
}

function OutputList({
  step,
  intro,
  outputs
}: {
  step: AutomationStepForm
  /** Whether later steps read them, or the steps inside the block. */
  intro: 'intro' | 'introInside'
  outputs: readonly AutomationCommandOutput[]
}) {
  const t = useTranslations('automationSteps.outputs')
  return (
    <div className='grid gap-3'>
      <p className='text-sm text-pretty text-foreground-muted'>
        {t.rich(intro, {
          step: step.id || t('thisStep'),
          code: chunks => <code className='font-mono text-foreground'>{chunks}</code>
        })}
      </p>
      <ul className='grid divide-y divide-surface-border/50'>
        {outputs.map(output => (
          <li
            key={output.key}
            className='grid gap-0.5 py-2.5'
          >
            <span className='flex min-w-0 items-baseline gap-2'>
              <code className='truncate font-mono text-sm'>{output.key}</code>
              <span className='text-xs text-foreground-muted'>{output.type}</span>
            </span>
            <span className='text-sm text-pretty text-foreground-muted'>{output.description || output.label}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
