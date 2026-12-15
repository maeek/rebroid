import { useTranslations } from 'next-intl'
import { SelectField, TextField } from '../shared/action-fields'
import { AdvancedActionFields } from '../shared/advanced-action-fields'
import { createNoInputAction } from '../shared/definition-builders'
import { DurationField } from '../shared/duration-field'
import { stringInputValue } from '../shared/input-values'
import type { AutomationActionDefinition, AutomationActionEditorProps } from '../automation-action-definition'

/** An example value, the same in every language. */
const settingKeyExample = 'screen_brightness…'

export const expandQuickSettingsAction = createNoInputAction({
  uses: 'android.expandQuickSettings',
  category: 'Device',
  iconKey: 'device',
  noInputMessage: 'systemPanels.expandQuickSettings'
})
export const collapsePanelsAction = createNoInputAction({
  uses: 'android.collapsePanels',
  category: 'Device',
  iconKey: 'device',
  noInputMessage: 'systemPanels.collapsePanels'
})

function OpenSystemSettingsEditor({ input, patchInput }: Pick<AutomationActionEditorProps, 'input' | 'patchInput'>) {
  const t = useTranslations('automationActions')
  return (
    <AdvancedActionFields
      label={t('openSettings.advanced')}
      summary={input.timeoutMs !== undefined && input.timeoutMs !== 10000 ? t('fields.customTimeout') : undefined}
    >
      <SelectField
        field='screen'
        label={t('openSettings.screen')}
        value={stringInputValue(input, 'screen', 'main')}
        options={[{ value: 'main', label: t('openSettings.mainScreen') }]}
        onChange={screen => patchInput({ screen })}
      />
      <DurationField
        input={input}
        field='timeoutMs'
        label={t('fields.timeout')}
        fallback={10000}
        min={100}
        patchInput={patchInput}
      />
    </AdvancedActionFields>
  )
}

export const openSystemSettingsAction: AutomationActionDefinition = {
  uses: 'android.openSystemSettings',
  category: 'Device',
  iconKey: 'device',
  defaultInput: () => ({ screen: 'main', timeoutMs: 10000 }),
  summary: (_input, t) => t('openSettings.mainScreen'),
  renderEditor: ({ input, patchInput }) => (
    <OpenSystemSettingsEditor
      input={input}
      patchInput={patchInput}
    />
  )
}

function GetSettingEditor({ input, patchInput }: Pick<AutomationActionEditorProps, 'input' | 'patchInput'>) {
  const t = useTranslations('automationActions')
  return (
    <div className='grid gap-4'>
      <SelectField
        field='namespace'
        label={t('getSetting.namespace')}
        value={stringInputValue(input, 'namespace', 'system')}
        options={[
          { value: 'system', label: t('getSetting.system') },
          { value: 'secure', label: t('getSetting.secure') },
          { value: 'global', label: t('getSetting.global') }
        ]}
        onChange={namespace => patchInput({ namespace })}
      />
      <TextField
        field='key'
        label={t('getSetting.key')}
        placeholder={settingKeyExample}
        value={stringInputValue(input, 'key')}
        onChange={key => patchInput({ key })}
      />
      <AdvancedActionFields
        label={t('getSetting.advanced')}
        summary={input.timeoutMs !== undefined && input.timeoutMs !== 10000 ? t('fields.customTimeout') : undefined}
      >
        <DurationField
          input={input}
          field='timeoutMs'
          label={t('fields.timeout')}
          fallback={10000}
          min={100}
          patchInput={patchInput}
        />
      </AdvancedActionFields>
    </div>
  )
}

export const getSettingAction: AutomationActionDefinition = {
  uses: 'android.getSetting',
  category: 'Device',
  iconKey: 'device',
  defaultInput: () => ({ namespace: 'system', key: '', timeoutMs: 10000 }),
  summary: (input, t) => stringInputValue(input, 'key') || t('getSetting.summaryEmpty'),
  renderEditor: ({ input, patchInput }) => (
    <GetSettingEditor
      input={input}
      patchInput={patchInput}
    />
  )
}
