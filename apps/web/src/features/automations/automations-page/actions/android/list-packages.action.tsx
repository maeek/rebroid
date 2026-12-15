import { useTranslations } from 'next-intl'
import { NumberField, SelectField, TextField } from '../shared/action-fields'
import { AdvancedActionFields } from '../shared/advanced-action-fields'
import { DurationField } from '../shared/duration-field'
import {
  booleanInputValue,
  normalizeBooleanInput,
  normalizeNumberInput,
  normalizeStringInput,
  numberInputValue,
  stringInputValue
} from '../shared/input-values'
import type { AutomationActionDefinition, AutomationActionEditorProps } from '../automation-action-definition'

/** An example value, the same in every language. */
const packagePrefixExample = 'com.example…'

function ListPackagesEditor({ input, patchInput }: Pick<AutomationActionEditorProps, 'input' | 'patchInput'>) {
  const t = useTranslations('automationActions')
  return (
    <div className='grid gap-3'>
      <TextField
        field='query'
        label={t('listPackages.filter')}
        placeholder={packagePrefixExample}
        value={stringInputValue(input, 'query')}
        onChange={value => patchInput({ query: value })}
      />
      <SelectField
        field='includeSystem'
        label={t('listPackages.set')}
        value={booleanInputValue(input, 'includeSystem', false) ? 'all' : 'third-party'}
        options={[
          { value: 'third-party', label: t('listPackages.thirdParty') },
          { value: 'all', label: t('listPackages.all') }
        ]}
        onChange={value => patchInput({ includeSystem: value === 'all' })}
      />
      <AdvancedActionFields
        label={t('listPackages.advanced')}
        summary={input.timeoutMs !== undefined && input.timeoutMs !== 10000 ? t('fields.customTimeout') : undefined}
      >
        <NumberField
          field='maxResults'
          label={t('fields.maxResults')}
          value={numberInputValue(input, 'maxResults', 50)}
          onChange={value => patchInput({ maxResults: value })}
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
    </div>
  )
}

export const listPackagesAction: AutomationActionDefinition = {
  uses: 'android.listPackages',
  category: 'Device',
  iconKey: 'search',
  defaultInput: () => ({ query: '', includeSystem: false, maxResults: 50, timeoutMs: 10000 }),
  normalizeInput: input => ({
    ...normalizeStringInput(input, 'query'),
    ...normalizeBooleanInput(input, 'includeSystem', false),
    ...normalizeNumberInput(input, 'maxResults', 50),
    ...normalizeNumberInput(input, 'timeoutMs', 10000)
  }),
  summary: (input, t) => {
    const query = stringInputValue(input, 'query')
    return query ? t('listPackages.summaryQuery', { query }) : t('listPackages.summaryAll')
  },
  renderEditor: ({ input, patchInput }) => (
    <ListPackagesEditor
      input={input}
      patchInput={patchInput}
    />
  )
}
