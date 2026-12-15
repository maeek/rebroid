import { useTranslations } from 'next-intl'
import { TextField } from '../shared/action-fields'
import { AdvancedActionFields } from '../shared/advanced-action-fields'
import { DurationField } from '../shared/duration-field'
import { normalizeStringInput, numberInputValue, stringInputValue } from '../shared/input-values'
import type { AutomationActionDefinition, AutomationActionEditorProps } from '../automation-action-definition'

/** An example value, the same in every language. */
const shellCommandExample = 'getprop ro.build.version.release…'

function AdbShellEditor({ input, patchInput }: Pick<AutomationActionEditorProps, 'input' | 'patchInput'>) {
  const t = useTranslations('automationActions')
  return (
    <div className='grid gap-3'>
      <TextField
        multiline
        field='command'
        label={t('adbShell.command')}
        placeholder={shellCommandExample}
        className='font-mono'
        description={t('adbShell.description')}
        value={stringInputValue(input, 'command')}
        onChange={value => patchInput({ command: value })}
      />
      <AdvancedActionFields
        label={t('adbShell.advanced')}
        summary={input.timeoutMs !== undefined && input.timeoutMs !== 15000 ? t('fields.customTimeout') : undefined}
      >
        <DurationField
          input={input}
          field='timeoutMs'
          label={t('fields.timeout')}
          fallback={15000}
          min={100}
          patchInput={patchInput}
        />
      </AdvancedActionFields>
    </div>
  )
}

export const adbShellAction: AutomationActionDefinition = {
  uses: 'android.adbShell',
  category: 'Device',
  iconKey: 'terminal',
  defaultInput: () => ({ command: '', timeoutMs: 15000 }),
  normalizeInput: input => ({
    ...normalizeStringInput(input, 'command'),
    timeoutMs: numberInputValue(input, 'timeoutMs', 15000)
  }),
  summary: (input, t) =>
    stringInputValue(input, 'command') ? t('adbShell.summaryCustom') : t('adbShell.summaryEmpty'),
  renderEditor: ({ input, patchInput }) => (
    <AdbShellEditor
      input={input}
      patchInput={patchInput}
    />
  )
}
