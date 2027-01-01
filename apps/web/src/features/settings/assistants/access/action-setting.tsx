import { useId } from 'react'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Hint } from '@/components/ui/hint'
import { DraftFieldLabel } from '@/components/ui/modified-indicator'
import { Switch } from '@/components/ui/switch'
import type { AssistantRule } from '@/shared/model/settings/assistant-rules'

/** One action of an area. */
export const ActionSetting = ({
  rule,
  allowed,
  reason,
  reasonId,
  modified,
  disabled,
  onChange
}: {
  rule: AssistantRule
  allowed: boolean
  /** Why it cannot be allowed, or does not work with the token that is checked. */
  reason?: string
  /** The same, where the area says it once for all its actions. */
  reasonId?: string
  modified: boolean
  disabled: boolean
  onChange: (allowed: boolean) => void
}) => {
  const t = useTranslations('settingsAssistants')
  const id = useId()
  return (
    <li
      data-rule={rule.id}
      className='flex min-h-11 min-w-0 items-center justify-between gap-4 py-2'
    >
      <div className='grid min-w-0 flex-1 gap-0.5'>
        <div className='flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm/6 touch:text-base/6'>
          <label
            htmlFor={id}
            className='min-w-0'
          >
            <DraftFieldLabel modified={modified}>{t(`rule.${rule.id}`)}</DraftFieldLabel>
          </label>
          {rule.losesData ? <Badge id={`${id}-loses`}>{t('losesData')}</Badge> : null}
        </div>
        {/* A refusal names the rule by its id, so a person can find it here. */}
        <code className='font-mono text-xs text-foreground-muted [overflow-wrap:anywhere]'>{rule.id}</code>
        {reason ? (
          <Hint
            id={`${id}-reason`}
            className='text-foreground'
          >
            {reason}
          </Hint>
        ) : null}
      </div>
      <Switch
        id={id}
        checked={allowed}
        disabled={disabled}
        aria-describedby={
          [rule.losesData && `${id}-loses`, reason && `${id}-reason`, reasonId].filter(Boolean).join(' ') || undefined
        }
        onCheckedChange={onChange}
      />
    </li>
  )
}
