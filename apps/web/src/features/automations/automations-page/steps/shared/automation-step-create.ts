import {
  workflowMachineTypes,
  machineTypeTargets,
  type WorkflowMachineType
} from '@rebroid/core/automation/machine-types'
import { managedKindTargets } from '@rebroid/core/automation/management/action'
import {
  defaultAlwaysStep,
  defaultConditionStep,
  defaultMachinesStep,
  defaultRefStep,
  defaultRepeatStep,
  defaultStep,
  defaultSwitchStep
} from '../../editor/builder-utils'
import { visitSteps } from '../tree/automation-step-tree'
import type { AutomationStepForm } from '../../editor/step-form'
import type { WorkflowCommand } from '@/shared/contracts/workflow-steps'
import type { AutomationValueRef } from '@rebroid/core/automation/definition'

/** Gives a new step an ID no other step in the workflow uses. */
export const withUniqueStepId = <T extends AutomationStepForm>(step: T, rootSteps: AutomationStepForm[]): T => {
  const usedIds = new Set<string>()
  visitSteps(rootSteps, (_, id) => {
    usedIds.add(id)
  })
  let id = step.id
  let suffix = 2
  while (usedIds.has(id)) id = `${step.id}-${suffix++}`
  return { ...step, id }
}

/** The machine that a step makes, with its type. Null for a step that makes none. */
export const createdMachine = (
  step: AutomationStepForm | undefined,
  commands: readonly WorkflowCommand[]
): { type: WorkflowMachineType; on: AutomationValueRef } | null => {
  if (step?.kind !== 'action') return null
  const command = commands.find(({ uses }) => uses === step.uses)
  const output = command?.management?.creates?.output
  const kind = command?.outputs.find(({ key }) => key === output)?.kind
  const target = kind && managedKindTargets[kind]
  const type = target && workflowMachineTypes.find(candidate => machineTypeTargets[candidate] === target)
  return type && output ? { type, on: { source: 'stepOutput', stepId: step.id.trim(), outputKey: output } } : null
}

/** The list that a step found, for a block that goes through it. */
const foundList = (
  step: AutomationStepForm | undefined,
  commands: readonly WorkflowCommand[]
): AutomationValueRef | undefined => {
  if (step?.kind !== 'action') return undefined
  const lists = commands.find(({ uses }) => uses === step.uses)?.outputs.filter(({ type }) => type === 'array') ?? []
  return lists.length === 1 ? { source: 'stepOutput', stepId: step.id.trim(), outputKey: lists[0].key } : undefined
}

type NewStepPlace = {
  commands: readonly WorkflowCommand[]
  rootSteps: AutomationStepForm[]
  index: number
  /** The step right before the new one. A Go back step returns to it, and a block on machines uses what it made. */
  previous?: AutomationStepForm
  /** The type that a block on machines starts with. */
  machineType?: WorkflowMachineType | null
}

/** Builds the step a picker choice names: a control block or an action. Null when the action is unknown. */
export const createStepForChoice = (
  choice: string,
  { commands, rootSteps, index, previous, machineType }: NewStepPlace
): AutomationStepForm | null => {
  const build = (): AutomationStepForm | null => {
    switch (choice) {
      case 'ref':
        return defaultRefStep(previous?.id.trim() ?? '', index)
      case 'condition':
        return { ...defaultConditionStep(index), thenSteps: [] }
      case 'switch':
        return { ...defaultSwitchStep(index), cases: [] }
      case 'repeat':
        return { ...defaultRepeatStep(index), steps: [] }
      case 'forEach':
        return {
          ...defaultRepeatStep(index),
          id: `for-each-${index}`,
          mode: 'forEach',
          forEach: { items: foundList(previous, commands) ?? [] },
          maxIterations: 100,
          steps: []
        }
      case 'machines': {
        const made = createdMachine(previous, commands)
        return made
          ? defaultMachinesStep(made.type, index, made.on)
          : defaultMachinesStep(machineType ?? 'android', index)
      }
      case 'always':
        return defaultAlwaysStep()
      default: {
        const action = commands.find(command => command.uses === choice)
        return action ? defaultStep(action, index) : null
      }
    }
  }
  const step = build()
  return step && withUniqueStepId(step, rootSteps)
}
