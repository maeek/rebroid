import { controlStepOutputs } from '@rebroid/core/automation/metadata'
import { useTranslations } from 'next-intl'
import type { AutomationStepForm } from '../../editor/builder-utils'
import type { AutomationCommand } from '@/shared/contracts/automation'

/** What a step makes available to later steps, for the inspector's Output tab. */
export function AutomationStepOutputs({ step, command }: { step: AutomationStepForm; command?: AutomationCommand }) {
  const t = useTranslations('automationSteps.outputs')
  const outputs = step.kind === 'action' ? (command?.outputs ?? []) : (controlStepOutputs[`flow.${step.kind}`] ?? [])
  if (outputs.length === 0) return <p className='text-sm text-foreground-muted'>{t('empty')}</p>
  return (
    <div className='grid gap-3'>
      <p className='text-sm text-pretty text-foreground-muted'>
        {t.rich('intro', {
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
