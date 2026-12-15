import { useTranslations } from 'next-intl'
import { SelectField, TextField } from '../shared/action-fields'
import { AdvancedActionFields } from '../shared/advanced-action-fields'
import { DurationField } from '../shared/duration-field'
import { normalizeStringInput, numberInputValue, stringInputValue } from '../shared/input-values'
import type { AutomationActionEditorProps } from '../automation-action-definition'

export const defaultUiTextInput = () => ({ text: '', match: 'exact', timeoutMs: 10000, intervalMs: 1000 })

export const normalizeUiTextInput = (input: Record<string, unknown>) => ({
  ...normalizeStringInput(input, 'text'),
  match: stringInputValue(input, 'match', 'exact'),
  timeoutMs: numberInputValue(input, 'timeoutMs', 10000),
  intervalMs: numberInputValue(input, 'intervalMs', 1000)
})

export function UiTextActionFields({ input, patchInput }: Pick<AutomationActionEditorProps, 'input' | 'patchInput'>) {
  const t = useTranslations('automationActions.uiText')
  return (
    <div className='grid gap-3'>
      <TextField
        field='text'
        label={t('text')}
        value={stringInputValue(input, 'text')}
        onChange={value => patchInput({ text: value })}
      />
      <SelectField
        field='match'
        label={t('match')}
        value={stringInputValue(input, 'match', 'exact')}
        options={[
          { value: 'exact', label: t('exact') },
          { value: 'contains', label: t('contains') }
        ]}
        onChange={value => patchInput({ match: value })}
      />
      <DurationField
        input={input}
        field='timeoutMs'
        label={t('waitUpTo')}
        fallback={10000}
        min={100}
        presets={[5, 10, 15, 30]}
        patchInput={patchInput}
      />
      <AdvancedActionFields
        label={t('interval')}
        summary={
          typeof input.intervalMs === 'number' && input.intervalMs !== 1000
            ? t('intervalSummary', { seconds: input.intervalMs / 1000 })
            : undefined
        }
        open={typeof input.intervalMs === 'number' && (input.intervalMs < 250 || input.intervalMs > 10000)}
      >
        <DurationField
          input={input}
          field='intervalMs'
          label={t('checkEvery')}
          fallback={1000}
          min={250}
          max={10000}
          patchInput={patchInput}
        />
      </AdvancedActionFields>
    </div>
  )
}
