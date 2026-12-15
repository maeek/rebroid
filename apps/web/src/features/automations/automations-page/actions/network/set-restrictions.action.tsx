import { useTranslations } from 'next-intl'
import { SelectField } from '../shared/action-fields'
import type { AutomationActionDefinition, AutomationActionEditorProps } from '../automation-action-definition'

const restrictionsValue = (enabled: unknown) => {
  if (typeof enabled !== 'boolean') return ''
  return enabled ? 'enabled' : 'disabled'
}

function SetRestrictionsEditor({ input, patchInput }: Pick<AutomationActionEditorProps, 'input' | 'patchInput'>) {
  const t = useTranslations('automationActions.network')
  return (
    <SelectField
      field='enabled'
      label={t('restrictions')}
      value={restrictionsValue(input.enabled)}
      options={[
        { value: 'enabled', label: t('enable') },
        { value: 'disabled', label: t('disable') }
      ]}
      onChange={value => patchInput({ enabled: value === 'enabled' })}
    />
  )
}

export const setRestrictionsAction: AutomationActionDefinition = {
  uses: 'container.network.setRestrictions',
  category: 'Network',
  iconKey: 'shield',
  defaultInput: () => ({}),
  summary: (input, t) => {
    if (typeof input.enabled !== 'boolean') return t('network.restrictionsSummaryEmpty')
    return input.enabled ? t('network.enable') : t('network.disable')
  },
  renderEditor: ({ input, patchInput }) => (
    <SetRestrictionsEditor
      input={input}
      patchInput={patchInput}
    />
  )
}
