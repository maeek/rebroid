import { hasActionInputBinding } from '@rebroid/core/automation/command-registry'
import { keyCombinationMaxLength, parseKeyCombination } from '@rebroid/core/automation/key-combination'
import { useTranslations } from 'next-intl'
import { NumberField, SelectField, TextField } from '../shared/action-fields'
import { AdvancedActionFields } from '../shared/advanced-action-fields'
import { numberInputValue, stringInputValue } from '../shared/input-values'
import type { AutomationActionDefinition, AutomationActionEditorProps } from '../automation-action-definition'

/** As the step takes them, and as keyboards name them in every language. */
const commonCombinations = [
  'Enter',
  'Escape',
  'Tab',
  'Win',
  'Alt+Tab',
  'Alt+F4',
  'Ctrl+C',
  'Ctrl+V',
  'Ctrl+S',
  'Ctrl+Alt+Delete'
]
const defaultKeys = 'Enter'
const customValue = 'custom'
const customExample = 'Ctrl+Shift+S…'

const commonCombination = (keys: string) =>
  commonCombinations.find(combination => combination.toLowerCase() === keys.trim().toLowerCase())

function PressKeysEditor({
  input,
  uiState,
  patchInput,
  patchUiState
}: Pick<AutomationActionEditorProps, 'input' | 'uiState' | 'patchInput' | 'patchUiState'>) {
  const t = useTranslations('automationActions.pressKeys')
  const keys = stringInputValue(input, 'keys', defaultKeys)
  const common = commonCombination(keys)
  // Kept apart from the keys: "Win" on the way to "Win+R" must not take the text field away.
  const custom = !common || uiState.customKeys === true
  // A value from an input or an earlier step, which the field above shows.
  const linked = typeof input.keys === 'object'
  const times = numberInputValue(input, 'times', 1)
  return (
    <div className='grid gap-3'>
      <SelectField
        field='keys'
        label={t('keys')}
        value={custom ? customValue : common}
        options={[...commonCombinations, { value: customValue, label: t('custom') }]}
        onChange={value => {
          if (value === customValue) patchUiState({ customKeys: true })
          else patchInput({ keys: value }, { customKeys: false })
        }}
      />
      {custom && !linked ? (
        <TextField
          verbatim
          label={t('customLabel')}
          description={t('customDescription')}
          placeholder={customExample}
          maxLength={keyCombinationMaxLength}
          error={parseKeyCombination(keys) ? undefined : t('invalid')}
          value={keys}
          onChange={value => patchInput({ keys: value }, { customKeys: true })}
        />
      ) : null}
      <AdvancedActionFields
        label={t('repeat')}
        summary={times === 1 ? undefined : t('timesSummary', { count: times })}
        open={hasActionInputBinding(input.times)}
      >
        <NumberField
          field='times'
          label={t('times')}
          description={t('timesDescription')}
          min={1}
          max={100}
          step={1}
          value={times}
          onChange={next => patchInput({ times: next })}
        />
      </AdvancedActionFields>
    </div>
  )
}

export const pressKeysAction: AutomationActionDefinition = {
  uses: 'keyboard.press',
  category: 'Desktop',
  iconKey: 'keyboard',
  defaultInput: () => ({ keys: defaultKeys, times: 1 }),
  normalizeInput: input => ({
    keys: stringInputValue(input, 'keys', defaultKeys),
    times: numberInputValue(input, 'times', 1)
  }),
  summaryIsComplete: true,
  summary: (input, t) => {
    const keys = stringInputValue(input, 'keys') || t('pressKeys.summaryEmpty')
    const times = numberInputValue(input, 'times', 1)
    return times === 1 ? keys : `${keys} · ${t('pressKeys.timesSummary', { count: times })}`
  },
  renderEditor: ({ input, uiState, patchInput, patchUiState }) => (
    <PressKeysEditor
      input={input}
      uiState={uiState}
      patchInput={patchInput}
      patchUiState={patchUiState}
    />
  )
}
