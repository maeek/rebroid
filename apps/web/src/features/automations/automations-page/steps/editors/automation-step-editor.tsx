'use client'

import { useContext } from 'react'
import { machineTypeTargets, type WorkflowMachineType } from '@rebroid/core/automation/machine-types'
import { managedKindTargets } from '@rebroid/core/automation/management/action'
import { Section } from '@/components/ui/section'
import {
  getActionUiStateFromInput,
  getAutomationActionDefinition,
  normalizeActionInput
} from '../../actions/action-registry'
import { TwinMachineField } from '../../actions/management/twin-machine-field'
import { machineFieldOf, namedInput, namedTwinsOf, nativeInput } from '../../actions/management/twins'
import { isThisMachine } from '../../actions/management/workflow-objects'
import { parseStepInput } from '../shared/automation-step-utils'
import { useOfferedCommands, WorkflowMachineTypeContext } from '../shared/workflow-machine-type'
import { WorkflowProblemsContext } from '../shared/workflow-problems-context'
import { AutomationInputContext } from '../value-ref/automation-input-bindings'
import type { AutomationActionEditorProps } from '../../actions/automation-action-definition'
import type { AutomationActionStepForm } from '../../editor/step-form'
import type { AutomationStepReferenceOption } from '../value-ref/automation-value-ref-constants'
import type { WorkflowCommand } from '@/shared/contracts/workflow-steps'

/** Several steps can do the same as one on the workflow's machine, each on machines of its own kind. */
const twinFits = (twin: WorkflowCommand, type: WorkflowMachineType | null | undefined) => {
  const kind = machineFieldOf(twin)?.kind
  return Boolean(type && kind && managedKindTargets[kind] === machineTypeTargets[type] && !twin.unavailable)
}

export function AutomationStepEditor({
  step,
  commands,
  stepOptions,
  onChange
}: {
  step: AutomationActionStepForm
  commands: WorkflowCommand[]
  stepOptions: AutomationStepReferenceOption[]
  onChange: (step: AutomationActionStepForm) => void
}) {
  const command = commands.find(item => item.uses === step.uses)
  const definition = getAutomationActionDefinition(step.uses, command)
  const input = parseStepInput(step)
  const offered = useOfferedCommands(commands)
  const machineType = useContext(WorkflowMachineTypeContext)
  const { focus } = useContext(WorkflowProblemsContext)
  const twin = namedTwinsOf(step.uses, commands).find(item => twinFits(item, machineType))

  const become = (uses: string, nextInput: Record<string, unknown>) =>
    onChange({
      ...step,
      uses,
      withJson: JSON.stringify(nextInput, null, 2),
      uiState: getActionUiStateFromInput(uses, nextInput)
    })

  const replaceInput = (nextInput: Record<string, unknown>) => {
    const native = offered.find(({ uses }) => uses === command?.management?.twin)
    const onOwnMachine = command && nativeInput(nextInput, command, native)
    if (native && onOwnMachine) {
      become(native.uses, onOwnMachine)
      return
    }
    const normalizedInput = normalizeActionInput(step.uses, nextInput)
    onChange({
      ...step,
      withJson: JSON.stringify(normalizedInput, null, 2),
      uiState: { ...(step.uiState ?? {}), ...getActionUiStateFromInput(step.uses, normalizedInput) }
    })
  }

  const patchUiState = (patch: Record<string, unknown>) => {
    onChange({
      ...step,
      uiState: { ...(step.uiState ?? {}), ...patch }
    })
  }

  const patchInput = (patch: Record<string, unknown>, uiPatch?: Record<string, unknown>) =>
    onChange({
      ...step,
      withJson: JSON.stringify({ ...input, ...patch }, null, 2),
      ...(uiPatch ? { uiState: { ...step.uiState, ...uiPatch } } : {})
    })
  const editorProps: AutomationActionEditorProps = {
    command,
    commands,
    input,
    uiState: step.uiState ?? {},
    patchInput,
    replaceInput,
    patchUiState,
    focus: focus?.stepKey === step.clientKey ? focus : undefined
  }

  return (
    <Section
      surface='plain'
      contentClassName='gap-5'
    >
      <AutomationInputContext.Provider
        key={`${step.clientKey}:${step.uses}`}
        value={{ command, input, stepOptions, patchInput }}
      >
        {twin ? (
          <TwinMachineField
            twin={twin}
            stepOptions={stepOptions}
            onChange={machine => {
              if (!isThisMachine(machine)) become(twin.uses, namedInput(input, twin, machine))
            }}
          />
        ) : null}
        <definition.Editor {...editorProps} />
      </AutomationInputContext.Provider>
    </Section>
  )
}
