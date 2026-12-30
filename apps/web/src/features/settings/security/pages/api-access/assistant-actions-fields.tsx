import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { assistantActionGroups } from '@/shared/model/settings/assistant-actions'
import type { AccessRules } from '@/shared/model/settings/access-rules'

type Allowed = AccessRules['assistantActions']

/** What assistants may do at most: a switch for each action, in a column for each group where there is room. */
export const AssistantActionsFields = ({
  allowed,
  loading,
  onChange
}: {
  allowed: Allowed
  loading: boolean
  onChange: (allowed: Allowed) => void
}) => {
  const t = useTranslations('settingsSecurity.apiAccess.actions')
  return (
    <div className='grid min-w-0 gap-x-10 gap-y-6 @min-[44rem]/settings-panel:grid-cols-2 @min-[66rem]/settings-panel:grid-cols-3'>
      {assistantActionGroups.map(({ id, actions }) => (
        <section
          key={id}
          aria-label={t(`groups.${id}`)}
          className='grid min-w-0 content-start gap-1'
        >
          <h3 className='text-sm font-medium touch:text-base/6'>{t(`groups.${id}`)}</h3>
          <div className='divide-y divide-surface-border/45'>
            {actions.map(action => (
              <FormField
                key={action}
                layout='horizontal'
                label={t(`${action}.name`)}
                description={t(`${action}.description`)}
                field={['assistantActions', action]}
                className='py-2.5'
              >
                {loading ? (
                  <Skeleton className='h-6 w-10 rounded-full' />
                ) : (
                  <Switch
                    checked={allowed[action]}
                    onCheckedChange={checked => onChange({ ...allowed, [action]: checked })}
                  />
                )}
              </FormField>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
