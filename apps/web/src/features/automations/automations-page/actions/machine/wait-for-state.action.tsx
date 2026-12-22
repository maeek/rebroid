import { useTranslations } from 'next-intl'
import { SelectField } from '../shared/action-fields'
import { DurationField } from '../shared/duration-field'
import { normalizeStringInput, numberInputValue, stringInputValue } from '../shared/input-values'
import type { AutomationActionDefinition, AutomationActionEditorProps } from '../automation-action-definition'

const defaultState = 'running'
const defaultTimeoutMs = 300_000

const awaitedStates = { running: 'running', 'shut-off': 'shutOff', 'guest-agent': 'guestAgent' } as const

const stateKey = (value: string) =>
  Object.hasOwn(awaitedStates, value) ? awaitedStates[value as keyof typeof awaitedStates] : null

function WaitForStateEditor({ input, patchInput }: Pick<AutomationActionEditorProps, 'input' | 'patchInput'>) {
  const t = useTranslations('automationActions.waitForState')
  const state = stringInputValue(input, 'state', defaultState)
  const key = stateKey(state)
  return (
    <>
      <SelectField
        field='state'
        label={t('label')}
        value={state}
        options={Object.entries(awaitedStates).map(([value, name]) => ({ value, label: t(name) }))}
        description={key ? t(`${key}Description`) : undefined}
        onChange={value => patchInput({ state: value })}
      />
      <DurationField
        input={input}
        field='timeoutMs'
        label={t('waitUpTo')}
        fallback={defaultTimeoutMs}
        min={1_000}
        max={1_800_000}
        presets={[60, 300, 900]}
        patchInput={patchInput}
      />
    </>
  )
}

export const waitForMachineStateAction: AutomationActionDefinition = {
  uses: 'machine.waitForState',
  category: 'Power',
  iconKey: 'clock',
  defaultInput: () => ({ state: defaultState, timeoutMs: defaultTimeoutMs }),
  normalizeInput: input => ({
    ...normalizeStringInput(input, 'state', defaultState),
    timeoutMs: numberInputValue(input, 'timeoutMs', defaultTimeoutMs)
  }),
  summaryIsComplete: true,
  summary: (input, t) => {
    // A value from an input or an earlier step is known only during the run.
    if (Object.values(input).some(value => typeof value === 'object')) return ''
    const key = stateKey(stringInputValue(input, 'state', defaultState))
    if (!key) return ''
    return t('waitForState.summary', {
      state: t(`waitForState.${key}`),
      seconds: numberInputValue(input, 'timeoutMs', defaultTimeoutMs) / 1000
    })
  },
  renderEditor: ({ input, patchInput }) => (
    <WaitForStateEditor
      input={input}
      patchInput={patchInput}
    />
  )
}
