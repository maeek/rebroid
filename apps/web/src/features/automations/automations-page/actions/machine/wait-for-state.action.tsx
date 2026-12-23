import { useContext } from 'react'
import { machineTypeTargets } from '@rebroid/core/automation/machine-types'
import {
  awaitedMachineStates,
  isAwaitedState,
  type AwaitedMachineState
} from '@rebroid/core/automation/target-capabilities'
import { useTranslations } from 'next-intl'
import { WorkflowMachineTypeContext } from '../../steps/shared/workflow-machine-type'
import { SelectField } from '../shared/action-fields'
import { DurationField } from '../shared/duration-field'
import { normalizeStringInput, numberInputValue, stringInputValue } from '../shared/input-values'
import type { AutomationActionDefinition, AutomationActionEditorProps } from '../automation-action-definition'

const defaultState = 'running'
const defaultTimeoutMs = 300_000

const stateKeys = {
  running: 'running',
  'shut-off': 'shutOff',
  'guest-agent': 'guestAgent',
  healthy: 'healthy'
} as const satisfies Record<AwaitedMachineState, string>

const stateKey = (value: string) => (Object.hasOwn(stateKeys, value) ? stateKeys[value as AwaitedMachineState] : null)

function WaitForStateEditor({ input, patchInput }: Pick<AutomationActionEditorProps, 'input' | 'patchInput'>) {
  const t = useTranslations('automationActions.waitForState')
  const state = stringInputValue(input, 'state', defaultState)
  const key = stateKey(state)
  const type = useContext(WorkflowMachineTypeContext)
  const kind = type && machineTypeTargets[type]
  const machine = type === 'docker' ? 'container' : 'other'
  // A state of another type stays visible until it is changed.
  const offered = awaitedMachineStates.filter(value => value === state || !kind || isAwaitedState(kind, value))
  return (
    <>
      <SelectField
        field='state'
        label={t('label', { machine })}
        value={state}
        options={offered.map(value => ({ value, label: t(stateKeys[value]) }))}
        description={key ? t(`${key}Description`, { machine }) : undefined}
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
