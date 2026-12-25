import { containerCommandUses } from '@rebroid/core/automation/command-registry'
import { useTranslations } from 'next-intl'
import { formatCommandLine, parseCommandLine } from '@/shared/model/command-line'
import { TextField } from '../shared/action-fields'
import { AdvancedActionFields } from '../shared/advanced-action-fields'
import { DurationField } from '../shared/duration-field'
import { numberInputValue, stringInputValue } from '../shared/input-values'
import type { AutomationActionDefinition, AutomationActionEditorProps } from '../automation-action-definition'

const defaultTimeoutMs = 60_000

/** Example values, the same in every language. */
const examples = { command: 'pg_dump -U postgres shop', user: '1000:1000', workingDirectory: '/data' }

const commandOf = (input: Record<string, unknown>) =>
  Array.isArray(input.command) ? input.command.filter(entry => typeof entry === 'string') : []

function RunCommandEditor({
  input,
  uiState,
  patchInput
}: Pick<AutomationActionEditorProps, 'input' | 'uiState' | 'patchInput'>) {
  const t = useTranslations('automationActions')
  const command = commandOf(input)
  const line = stringInputValue(uiState, 'commandLine', formatCommandLine(command))
  const { complete } = parseCommandLine(line)
  const timeoutMs = numberInputValue(input, 'timeoutMs', defaultTimeoutMs)
  const setOptional = (field: string, value: string) => patchInput({ [field]: value || undefined })
  const user = stringInputValue(input, 'user')
  const workingDirectory = stringInputValue(input, 'workingDirectory')
  const changed = [
    ...(user ? [t('runCommand.user')] : []),
    ...(workingDirectory ? [t('runCommand.workingDirectory')] : []),
    ...(timeoutMs === defaultTimeoutMs ? [] : [t('fields.customTimeout')])
  ]
  return (
    <div className='grid gap-3'>
      <TextField
        multiline
        verbatim
        field='command'
        label={t('runCommand.command')}
        placeholder={examples.command}
        className='font-mono'
        description={t('runCommand.commandDescription')}
        error={complete ? undefined : t('runCommand.incomplete')}
        value={line}
        onChange={value => {
          const parsed = parseCommandLine(value)
          // A line that is not finished must not run as something else than it shows.
          patchInput({ command: parsed.complete ? parsed.command : [] }, { commandLine: value })
        }}
      />
      <AdvancedActionFields
        label={t('runCommand.options')}
        summary={changed.join(', ') || undefined}
      >
        {command.length > 0 ? (
          <div className='grid gap-1.5 text-sm'>
            <p className='font-medium'>{t('runCommand.entries')}</p>
            <ol
              aria-label={t('runCommand.entries')}
              className='grid gap-1 font-mono text-xs text-foreground-muted'
            >
              {command.map((entry, index) => (
                <li
                  key={index}
                  className='flex gap-2'
                >
                  <span
                    aria-hidden
                    className='w-5 shrink-0 text-right tabular-nums'
                  >
                    {index + 1}
                  </span>
                  <span className='min-w-0 whitespace-pre-wrap text-foreground [overflow-wrap:anywhere]'>
                    {entry || '""'}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        ) : null}
        <TextField
          verbatim
          field='user'
          label={t('runCommand.user')}
          placeholder={examples.user}
          description={t('runCommand.userDescription')}
          value={user}
          onChange={value => setOptional('user', value)}
        />
        <TextField
          verbatim
          field='workingDirectory'
          label={t('runCommand.workingDirectory')}
          placeholder={examples.workingDirectory}
          description={t('runCommand.workingDirectoryDescription')}
          error={workingDirectory && !workingDirectory.startsWith('/') ? t('runCommand.absolutePath') : undefined}
          value={workingDirectory}
          onChange={value => setOptional('workingDirectory', value)}
        />
        <DurationField
          input={input}
          field='timeoutMs'
          label={t('runCommand.timeLimit')}
          fallback={defaultTimeoutMs}
          min={1_000}
          max={3_600_000}
          presets={[60, 300, 1800]}
          patchInput={patchInput}
        />
      </AdvancedActionFields>
    </div>
  )
}

export const runContainerCommandAction: AutomationActionDefinition = {
  uses: containerCommandUses,
  category: 'Container',
  iconKey: 'terminal',
  defaultInput: () => ({ command: [], timeoutMs: defaultTimeoutMs }),
  normalizeInput: input => ({
    timeoutMs: numberInputValue(input, 'timeoutMs', defaultTimeoutMs)
  }),
  fromBackendInput: input => ({ commandLine: formatCommandLine(commandOf(input)) }),
  summary: (input, t) => formatCommandLine(commandOf(input)) || t('runCommand.summaryEmpty'),
  renderEditor: ({ input, uiState, patchInput }) => (
    <RunCommandEditor
      input={input}
      uiState={uiState}
      patchInput={patchInput}
    />
  )
}
