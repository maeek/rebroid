import { useTranslations } from 'next-intl'
import { SelectField, TextField } from '../shared/action-fields'
import { AdvancedActionFields } from '../shared/advanced-action-fields'
import { DurationField } from '../shared/duration-field'
import { booleanInputValue, normalizeStringInput, numberInputValue, stringInputValue } from '../shared/input-values'
import type { AutomationActionDefinition, AutomationActionEditorProps } from '../automation-action-definition'

/** An example value, the same in every language. */
const packageIdExample = 'com.example.app…'

function LaunchPackageEditor({ input, patchInput }: Pick<AutomationActionEditorProps, 'input' | 'patchInput'>) {
  const t = useTranslations('automationActions')
  return (
    <div className='grid gap-3'>
      <TextField
        field='packageName'
        label={t('launchPackage.packageId')}
        placeholder={packageIdExample}
        value={stringInputValue(input, 'packageName')}
        onChange={value => patchInput({ packageName: value })}
      />
      <SelectField
        field='requireSuccess'
        label={t('launchPackage.ifFails')}
        value={booleanInputValue(input, 'requireSuccess') ? 'fail' : 'continue'}
        options={[
          { value: 'continue', label: t('launchPackage.continue') },
          { value: 'fail', label: t('launchPackage.fail') }
        ]}
        onChange={value => patchInput({ requireSuccess: value === 'fail' })}
      />
      <AdvancedActionFields
        label={t('launchPackage.advanced')}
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

export const launchPackageAction: AutomationActionDefinition = {
  uses: 'android.launchPackage',
  category: 'Device',
  iconKey: 'device',
  defaultInput: () => ({ packageName: '', timeoutMs: 10000, requireSuccess: false }),
  normalizeInput: input => ({
    ...normalizeStringInput(input, 'packageName'),
    timeoutMs: numberInputValue(input, 'timeoutMs', 10000),
    requireSuccess: booleanInputValue(input, 'requireSuccess')
  }),
  summary: (input, t) => stringInputValue(input, 'packageName') || t('launchPackage.summaryEmpty'),
  renderEditor: ({ input, patchInput }) => (
    <LaunchPackageEditor
      input={input}
      patchInput={patchInput}
    />
  )
}
