import { useTranslations } from 'next-intl'
import { SelectField } from '../shared/action-fields'
import { normalizeStringInput, stringInputValue } from '../shared/input-values'
import type { AutomationActionDefinition, AutomationActionEditorProps } from '../automation-action-definition'

const displayOrientations = {
  portrait: 'portrait',
  landscape: 'landscape',
  'reverse-portrait': 'reversePortrait',
  'reverse-landscape': 'reverseLandscape'
} as const

const orientationKey = (value: string) =>
  Object.hasOwn(displayOrientations, value) ? displayOrientations[value as keyof typeof displayOrientations] : null

function RotateDisplayEditor({ input, patchInput }: Pick<AutomationActionEditorProps, 'input' | 'patchInput'>) {
  const t = useTranslations('automationActions.rotate')
  return (
    <SelectField
      field='orientation'
      label={t('label')}
      value={stringInputValue(input, 'orientation', 'landscape')}
      options={Object.entries(displayOrientations).map(([value, key]) => ({ value, label: t(key) }))}
      onChange={value => patchInput({ orientation: value })}
    />
  )
}

export const rotateDisplayAction: AutomationActionDefinition = {
  uses: 'android.rotateDisplay',
  category: 'Device',
  iconKey: 'rotate',
  defaultInput: () => ({ orientation: 'landscape' }),
  normalizeInput: input => normalizeStringInput(input, 'orientation', 'landscape'),
  summary: (input, t) => {
    const key = orientationKey(stringInputValue(input, 'orientation', 'landscape'))
    return key ? t(`rotate.${key}`) : t('rotate.summaryEmpty')
  },
  renderEditor: ({ input, patchInput }) => (
    <RotateDisplayEditor
      input={input}
      patchInput={patchInput}
    />
  )
}
