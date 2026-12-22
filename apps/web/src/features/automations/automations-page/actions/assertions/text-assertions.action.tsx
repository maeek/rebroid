import { useTranslations } from 'next-intl'
import { SelectField, TextField } from '../shared/action-fields'
import { AdvancedActionFields } from '../shared/advanced-action-fields'
import { stringInputValue } from '../shared/input-values'
import type { AutomationActionDefinition, AutomationActionEditorProps } from '../automation-action-definition'

function TextAssertionEditor({
  expectMissing,
  input,
  patchInput
}: { expectMissing: boolean } & Pick<AutomationActionEditorProps, 'input' | 'patchInput'>) {
  const t = useTranslations('automationActions.assertions')
  return (
    <div className='grid gap-4'>
      <TextField
        field='text'
        label={t('text')}
        description={expectMissing ? t('missingDescription') : t('existsDescription')}
        value={stringInputValue(input, 'text')}
        onChange={text => patchInput({ text })}
      />
      <SelectField
        field='match'
        label={t('match')}
        description={input.source === 'xml' ? t('xmlMatchDescription') : undefined}
        value={stringInputValue(input, 'match', 'exact')}
        options={[
          { value: 'exact', label: t('exact') },
          { value: 'contains', label: t('contains') }
        ]}
        onChange={match => patchInput({ match })}
      />
      <AdvancedActionFields
        label={t('source')}
        summary={input.source === 'xml' ? t('xml') : undefined}
      >
        <SelectField
          field='source'
          label={t('searchIn')}
          value={stringInputValue(input, 'source', 'label')}
          options={[
            { value: 'label', label: t('labels') },
            { value: 'xml', label: t('xml') }
          ]}
          onChange={source => patchInput({ source })}
        />
      </AdvancedActionFields>
    </div>
  )
}

const createTextAssertion = (uses: string, iconKey: 'check' | 'x'): AutomationActionDefinition => ({
  uses,
  category: 'Assertions',
  iconKey,
  defaultInput: () => ({ text: '' }),
  summary: (input, t) => stringInputValue(input, 'text') || t('assertions.summaryEmpty'),
  renderEditor: ({ input, patchInput }) => (
    <TextAssertionEditor
      expectMissing={iconKey === 'x'}
      input={input}
      patchInput={patchInput}
    />
  )
})

export const textExistsAction = createTextAssertion('android.assertTextExists', 'check')
export const textMissingAction = createTextAssertion('android.assertTextMissing', 'x')
