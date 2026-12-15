import { useTranslations } from 'next-intl'
import { DurationField } from '../shared/duration-field'
import { numberInputValue } from '../shared/input-values'
import type { AutomationActionDefinition, AutomationActionEditorProps } from '../automation-action-definition'

function WaitEditor({ input, patchInput }: Pick<AutomationActionEditorProps, 'input' | 'patchInput'>) {
  const t = useTranslations('automationActions.fields')
  return (
    <DurationField
      input={input}
      label={t('duration')}
      fallback={1000}
      min={1}
      presets={[0.5, 1, 2, 5]}
      patchInput={patchInput}
    />
  )
}

export const waitAction: AutomationActionDefinition = {
  uses: 'android.wait',
  category: 'Device',
  iconKey: 'clock',
  defaultInput: () => ({ durationMs: 1000 }),
  normalizeInput: input => ({ durationMs: numberInputValue(input, 'durationMs', 1000) }),
  summary: (input, t) => t('wait.summary', { seconds: numberInputValue(input, 'durationMs', 1000) / 1000 }),
  renderEditor: ({ input, patchInput }) => (
    <WaitEditor
      input={input}
      patchInput={patchInput}
    />
  )
}
