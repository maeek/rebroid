import { useTranslations } from 'next-intl'
import { NoInputState, TextField } from '../shared/action-fields'
import { createFieldsAction } from '../shared/fields-action'
import { stringInputValue } from '../shared/input-values'
import { commandTimeout } from './command-timeout'
import type { AutomationActionDefinition, AutomationActionEditorProps } from '../automation-action-definition'

const extrasOf = (input: Record<string, unknown>) =>
  typeof input.extras === 'object' && input.extras !== null
    ? Object.entries(input.extras).filter((entry): entry is [string, string] => typeof entry[1] === 'string')
    : []

const formatExtras = (extras: [string, string][]) => extras.map(entry => entry.join('=')).join('\n')

/** One name=value per line. A line that is not finished gets no name, so the step cannot run without it. */
const parseExtras = (text: string): Record<string, string> =>
  Object.fromEntries(
    text
      .split('\n')
      .filter(line => line.trim())
      .map(line => {
        const end = line.indexOf('=')
        return end < 0 ? ['', line] : [line.slice(0, end).trim(), line.slice(end + 1)]
      })
  )

const fields = createFieldsAction({
  uses: 'android.launchActivity',
  iconKey: 'device',
  fields: [
    { kind: 'text', name: 'packageName', label: 'launchPackage.packageId', placeholder: 'com.example.app…' },
    {
      kind: 'text',
      name: 'activity',
      label: 'launchActivity.activity',
      description: 'launchActivity.activityDescription',
      placeholder: '.SettingsActivity…'
    },
    { kind: 'advanced', label: 'launchActivity.advanced', fields: [commandTimeout] }
  ],
  summary: ({ packageName, activity }, t) =>
    activity ? [packageName, activity].filter(Boolean).join('/') : t('launchActivity.summaryEmpty')
})

function LaunchActivityEditor(props: AutomationActionEditorProps) {
  const t = useTranslations('automationActions')
  const extras = extrasOf(props.input)
  const text = stringInputValue(props.uiState, 'extras', formatExtras(extras))
  return (
    <div className='grid gap-4'>
      <fields.Editor {...props} />
      {extras.some(([, value]) => value.includes('\n')) ? (
        <NoInputState message={t('fields.editInYaml', { label: t('launchActivity.extras') })} />
      ) : (
        <TextField
          multiline
          verbatim
          field='extras'
          label={t('launchActivity.extras')}
          description={t('launchActivity.extrasDescription')}
          className='font-mono'
          error={'' in parseExtras(text) ? t('launchActivity.extrasInvalid') : undefined}
          value={text}
          onChange={value => props.patchInput({ extras: parseExtras(value) }, { extras: value })}
        />
      )}
    </div>
  )
}

export const launchActivityAction: AutomationActionDefinition = {
  ...fields,
  defaultInput: () => ({ ...fields.defaultInput(), extras: {} }),
  fromBackendInput: input => ({ extras: formatExtras(extrasOf(input)) }),
  Editor: LaunchActivityEditor
}
