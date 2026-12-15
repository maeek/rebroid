import { useTranslations } from 'next-intl'
import { SelectField } from '../shared/action-fields'
import { normalizeStringInput, stringInputValue } from '../shared/input-values'
import type { AutomationActionDefinition, AutomationActionEditorProps } from '../automation-action-definition'
import type { ViewerCommand } from '@rebroid/core/android/viewer-control'

const controls = {
  back: 'back',
  home: 'home',
  recents: 'recents',
  wake: 'wake',
  sleep: 'sleep',
  power: 'power',
  rotate: 'rotate',
  'volume-up': 'volumeUp',
  'volume-down': 'volumeDown',
  mute: 'mute',
  'expand-settings': 'expandSettings',
  'collapse-panels': 'collapsePanels'
} as const satisfies Record<ViewerCommand, string>

const controlKey = (value: string) => (Object.hasOwn(controls, value) ? controls[value as keyof typeof controls] : null)

function ViewerCommandEditor({ input, patchInput }: Pick<AutomationActionEditorProps, 'input' | 'patchInput'>) {
  const t = useTranslations('automationActions.viewerCommand')
  return (
    <SelectField
      field='command'
      label={t('label')}
      value={stringInputValue(input, 'command', 'wake')}
      options={Object.entries(controls).map(([value, key]) => ({ value, label: t(key) }))}
      onChange={value => patchInput({ command: value })}
    />
  )
}

export const viewerCommandAction: AutomationActionDefinition = {
  uses: 'android.viewerCommand',
  category: 'Device',
  iconKey: 'device',
  defaultInput: () => ({ command: 'wake' }),
  normalizeInput: input => normalizeStringInput(input, 'command', 'wake'),
  summary: (input, t) => {
    const key = controlKey(stringInputValue(input, 'command', 'wake'))
    return key ? t(`viewerCommand.${key}`) : t('viewerCommand.summaryEmpty')
  },
  renderEditor: ({ input, patchInput }) => (
    <ViewerCommandEditor
      input={input}
      patchInput={patchInput}
    />
  )
}
