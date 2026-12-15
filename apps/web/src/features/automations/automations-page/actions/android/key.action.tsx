import { useTranslations } from 'next-intl'
import { SelectField, TextField } from '../shared/action-fields'
import { normalizeStringInput, stringInputValue } from '../shared/input-values'
import type { AutomationActionDefinition, AutomationActionEditorProps } from '../automation-action-definition'

/** An example value, the same in every language. */
const keyCodeExample = 'KEYCODE_ENTER…'

const commonKeys = {
  BACK: 'back',
  HOME: 'home',
  ENTER: 'enter',
  TAB: 'tab',
  ESCAPE: 'escape',
  MENU: 'menu',
  POWER: 'power',
  VOLUME_UP: 'volumeUp',
  VOLUME_DOWN: 'volumeDown'
} as const

const isCommonKey = (key: string): key is keyof typeof commonKeys => Object.hasOwn(commonKeys, key)

function KeyEditor({ input, patchInput }: Pick<AutomationActionEditorProps, 'input' | 'patchInput'>) {
  const t = useTranslations('automationActions.key')
  const key = stringInputValue(input, 'key', 'ENTER')
  const selected = isCommonKey(key) ? key : 'custom'

  return (
    <div className='grid gap-3'>
      <SelectField
        field='key'
        label={t('label')}
        value={selected}
        options={[
          ...Object.entries(commonKeys).map(([value, label]) => ({ value, label: t(label) })),
          { value: 'custom', label: t('custom') }
        ]}
        onChange={value => patchInput({ key: value === 'custom' ? '' : value })}
      />
      {selected === 'custom' ? (
        <TextField
          label={t('customLabel')}
          placeholder={keyCodeExample}
          value={key}
          onChange={value => patchInput({ key: value })}
        />
      ) : null}
    </div>
  )
}

export const keyAction: AutomationActionDefinition = {
  uses: 'android.key',
  category: 'Device',
  iconKey: 'keyboard',
  defaultInput: () => ({ key: 'ENTER' }),
  normalizeInput: input => normalizeStringInput(input, 'key', 'ENTER'),
  summary: input => stringInputValue(input, 'key', 'ENTER'),
  renderEditor: ({ input, patchInput }) => (
    <KeyEditor
      input={input}
      patchInput={patchInput}
    />
  )
}
