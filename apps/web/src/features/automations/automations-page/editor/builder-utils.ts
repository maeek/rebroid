import {
  AUTOMATION_API_VERSION,
  AUTOMATION_KIND,
  AUTOMATION_STEP_OUTCOMES,
  visitAutomationSteps
} from '@rebroid/core/automation/definition'
import { newMachineInput } from '@rebroid/core/automation/definition-upgrade'
import { machineInputs, valueInputs } from '@rebroid/core/automation/workflow-inputs'
import { stringify as stringifyYaml } from 'yaml'
import {
  getActionUiStateFromInput,
  getBackendActionInput,
  getDefaultActionInput,
  normalizeActionInput
} from '../actions/action-registry'
import type { Automation, AutomationCommand } from '@/shared/contracts/automation'
import type {
  AutomationActionStep,
  AutomationConditionStep,
  AutomationDefinition,
  AutomationDefinitionStep,
  AutomationConditionExpression,
  AutomationValueRef,
  AutomationRefStep,
  AutomationRepeatStep,
  AutomationSwitchStep,
  AutomationStepOutcome,
  AutomationStepOutcomeAction,
  AutomationStepOutcomeKey,
  AutomationTag
} from '@rebroid/core/automation/definition'
import type { WorkflowTargetKind } from '@rebroid/core/automation/target-capabilities'

/** What happens after an action ends a certain way: a terminal action, or a branch of steps that then continues. */
export type AutomationStepOutcomeForm = AutomationStepOutcomeAction | { steps: AutomationStepForm[] }

export type AutomationStepOutcomesForm = Partial<Record<AutomationStepOutcomeKey, AutomationStepOutcomeForm>>

export interface AutomationActionStepForm {
  kind: 'action'
  clientKey: string
  id: string
  uses: string
  withJson: string
  uiState?: Record<string, unknown>
  /** Ends the step as timed out after this many milliseconds. */
  timeoutMs?: number
  outcomes?: AutomationStepOutcomesForm
}

export interface AutomationConditionStepForm {
  kind: 'condition'
  clientKey: string
  id: string
  condition: AutomationConditionExpression
  thenSteps: AutomationStepForm[]
  elseSteps: AutomationStepForm[]
}

export interface AutomationSwitchCaseForm {
  clientKey: string
  value: unknown
  steps: AutomationStepForm[]
}

export interface AutomationSwitchStepForm {
  kind: 'switch'
  clientKey: string
  id: string
  value: AutomationValueRef
  cases: AutomationSwitchCaseForm[]
  defaultSteps: AutomationStepForm[]
}

export interface AutomationRepeatStepForm {
  kind: 'repeat'
  clientKey: string
  id: string
  mode: 'count' | 'while'
  count: number
  while: AutomationConditionExpression
  maxIterations: number
  steps: AutomationStepForm[]
}

/** Jumps back to an earlier step. The canvas draws it as a loop connection. */
export interface AutomationRefStepForm {
  kind: 'ref'
  clientKey: string
  id: string
  target: string
  maxJumps: number
}

export type AutomationStepForm =
  | AutomationActionStepForm
  | AutomationConditionStepForm
  | AutomationSwitchStepForm
  | AutomationRepeatStepForm
  | AutomationRefStepForm

export interface AutomationFormState {
  inputs?: AutomationDefinition['spec']['inputs']
  id: string | null
  name: string
  description: string
  tags: AutomationTag[]
  steps: AutomationStepForm[]
}

const createClientKey = (seed?: string) => seed ?? globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`

const stepIdBase = (uses: string) =>
  uses
    .split('.')
    .at(-1)
    ?.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`)
    .replace(/^-/, '') || 'step'

export const defaultStep = (
  action: string | AutomationCommand = 'android.viewerCommand',
  index = 1,
  clientKey?: string
): AutomationActionStepForm => {
  const uses = typeof action === 'string' ? action : action.uses
  const input = getDefaultActionInput(uses, typeof action === 'string' ? undefined : action)

  return {
    kind: 'action',
    clientKey: createClientKey(clientKey),
    id: uses === 'android.viewerCommand' && index === 1 ? 'wake-device' : `${stepIdBase(uses)}-${index}`,
    uses,
    withJson: JSON.stringify(input, null, 2),
    uiState: getActionUiStateFromInput(uses, input)
  }
}

/**
 * The step a new workflow starts with: waking the device, or starting the machine where no device can be used. None
 * while both kinds are on, because either step would keep the workflow from running on the other kind.
 */
export const firstWorkflowAction = (
  commands: readonly AutomationCommand[],
  targetKinds: readonly WorkflowTargetKind[]
) => {
  if (targetKinds.length > 1) return null
  const offered = commands.filter(command => !command.notOffered)
  return (
    offered.find(command => command.uses === 'android.viewerCommand') ??
    offered.find(command => command.uses === 'machine.start') ??
    offered[0] ??
    null
  )
}

export const defaultForm = (
  action: string | AutomationCommand | null = 'android.viewerCommand',
  name = 'New workflow'
): AutomationFormState => ({
  id: null,
  name,
  description: '',
  tags: [],
  steps: action ? [defaultStep(action, 1, 'spec.steps[0]')] : []
})

const defaultConditionExpression = (): AutomationConditionExpression => ({
  groups: [
    {
      conditions: [
        {
          value: { source: 'runContext', key: 'targetDeviceId' },
          operator: 'exists'
        }
      ]
    }
  ]
})

export const defaultConditionStep = (
  index = 1,
  clientKey?: string,
  action: string | AutomationCommand = 'flow.wait'
): AutomationConditionStepForm => ({
  kind: 'condition',
  clientKey: createClientKey(clientKey),
  id: `condition-${index}`,
  condition: defaultConditionExpression(),
  thenSteps: [defaultStep(action, 1)],
  elseSteps: []
})

export const defaultSwitchStep = (
  index = 1,
  clientKey?: string,
  action: string | AutomationCommand = 'debug.log'
): AutomationSwitchStepForm => ({
  kind: 'switch',
  clientKey: createClientKey(clientKey),
  id: `switch-${index}`,
  value: { source: 'runContext', key: 'targetProfileName' },
  cases: [
    {
      clientKey: createClientKey(),
      value: 'default',
      steps: [defaultStep(action, 1)]
    }
  ],
  defaultSteps: []
})

export const defaultRepeatStep = (
  index = 1,
  clientKey?: string,
  action: string | AutomationCommand = 'flow.wait'
): AutomationRepeatStepForm => ({
  kind: 'repeat',
  clientKey: createClientKey(clientKey),
  id: `repeat-${index}`,
  mode: 'count',
  count: 2,
  while: defaultConditionExpression(),
  maxIterations: 2,
  steps: [defaultStep(action, 1)]
})

export const defaultRefStep = (target: string, index = 1, clientKey?: string): AutomationRefStepForm => ({
  kind: 'ref',
  clientKey: createClientKey(clientKey),
  id: `go-back-${index}`,
  target,
  maxJumps: 3
})

export const definitionToForm = (
  definition: AutomationDefinition,
  id: string | null = null,
  previousSteps: AutomationStepForm[] = []
): AutomationFormState => {
  const keyByStepId = new Map<string, string>()
  const usedKeys = new Set<string>()
  const collectKeys = (steps: AutomationStepForm[]) => {
    for (const step of steps) {
      const stepId = step.id.trim()
      if (!keyByStepId.has(stepId)) keyByStepId.set(stepId, step.clientKey)
      usedKeys.add(step.clientKey)
      if (step.kind === 'condition') {
        collectKeys(step.thenSteps)
        collectKeys(step.elseSteps)
      } else if (step.kind === 'switch') {
        step.cases.forEach(item => collectKeys(item.steps))
        collectKeys(step.defaultSteps)
      } else if (step.kind === 'repeat') {
        collectKeys(step.steps)
      } else if (step.kind === 'action') {
        for (const { outcome } of actionOutcomeEntries(step)) if (isOutcomeBranch(outcome)) collectKeys(outcome.steps)
      }
    }
  }
  collectKeys(previousSteps)
  const resolveKey: StepClientKey = (stepId, path) => {
    const existingKey = keyByStepId.get(stepId)
    if (existingKey) return existingKey
    return createClientKey(usedKeys.has(path) ? undefined : path)
  }

  return {
    id,
    ...(definition.spec.inputs && { inputs: definition.spec.inputs }),
    name: definition.metadata.name,
    description: definition.metadata.description ?? '',
    tags: definition.metadata.tags ?? [],
    steps: definition.spec.steps.map((step, index) => stepToForm(step, `spec.steps[${index}]`, resolveKey))
  }
}

export const isOutcomeBranch = (
  outcome: AutomationStepOutcomeForm | undefined
): outcome is { steps: AutomationStepForm[] } => typeof outcome === 'object' && outcome !== null

/** The outcomes an action has set, in their fixed order. */
export const actionOutcomeEntries = (step: AutomationActionStepForm) =>
  AUTOMATION_STEP_OUTCOMES.flatMap(key => {
    const outcome = step.outcomes?.[key]
    return outcome === undefined ? [] : [{ key, outcome }]
  })

export const automationToForm = (automation: Automation): AutomationFormState =>
  definitionToForm(automation.definition, automation.id)

type StepClientKey = (id: string, path: string) => string

const stepToForm = (step: AutomationDefinitionStep, path: string, resolveKey: StepClientKey): AutomationStepForm => {
  const clientKey = resolveKey(step.id, path)
  if ('type' in step && step.type === 'condition') {
    return {
      kind: 'condition',
      clientKey,
      id: step.id,
      condition: step.condition,
      thenSteps: step.then.map((item, index) => stepToForm(item, `${path}.then[${index}]`, resolveKey)),
      elseSteps: (step.else ?? []).map((item, index) => stepToForm(item, `${path}.else[${index}]`, resolveKey))
    }
  }

  if ('type' in step && step.type === 'switch') {
    return {
      kind: 'switch',
      clientKey,
      id: step.id,
      value: step.value,
      cases: step.cases.map((item, index) => ({
        clientKey: createClientKey(`${clientKey}.cases[${index}]`),
        value: item.value,
        steps: item.steps.map((caseStep, stepIndex) =>
          stepToForm(caseStep, `${path}.cases[${index}].steps[${stepIndex}]`, resolveKey)
        )
      })),
      defaultSteps: (step.default ?? []).map((item, index) => stepToForm(item, `${path}.default[${index}]`, resolveKey))
    }
  }

  if ('type' in step && step.type === 'ref') {
    return { kind: 'ref', clientKey, id: step.id, target: step.target, maxJumps: step.maxJumps }
  }

  if ('type' in step && step.type === 'repeat') {
    return {
      kind: 'repeat',
      clientKey,
      id: step.id,
      mode: step.count === undefined ? 'while' : 'count',
      count: step.count ?? 1,
      while: step.while ?? defaultConditionExpression(),
      maxIterations: step.maxIterations,
      steps: step.steps.map((item, index) => stepToForm(item, `${path}.steps[${index}]`, resolveKey))
    }
  }

  const input = normalizeActionInput(step.uses, step.with ?? {})
  const outcomes: AutomationStepOutcomesForm = {}
  for (const key of AUTOMATION_STEP_OUTCOMES) {
    const outcome = step[key]
    if (outcome === undefined) continue
    outcomes[key] =
      typeof outcome === 'string'
        ? outcome
        : {
            steps: outcome.steps.map((item, index) => stepToForm(item, `${path}.${key}.steps[${index}]`, resolveKey))
          }
  }

  return {
    kind: 'action',
    clientKey,
    id: step.id,
    uses: step.uses,
    withJson: JSON.stringify(input, null, 2),
    uiState: getActionUiStateFromInput(step.uses, input),
    ...(step.timeoutMs !== undefined && { timeoutMs: step.timeoutMs }),
    ...(Object.keys(outcomes).length > 0 && { outcomes })
  }
}

/** A branch with no steps yet is left out, so the outcome keeps its default until steps are added. */
const outcomeFormToDefinition = (outcome: AutomationStepOutcomeForm): AutomationStepOutcome | undefined => {
  if (!isOutcomeBranch(outcome)) return outcome
  return outcome.steps.length ? { steps: outcome.steps.map(stepFormToDefinition) } : undefined
}

/**
 * The machine first, then the values. A new workflow has no machine input until the editor asks for its type, so it
 * follows from the steps: only a virtual machine has power steps.
 */
const withMachine = (inputs: AutomationFormState['inputs'], steps: AutomationDefinitionStep[]) => {
  const values = valueInputs(inputs)
  const machines = machineInputs(inputs)
  if (machines.length > 0) return [...machines, ...values]
  let hasPowerStep = false
  visitAutomationSteps(steps, step => {
    if ('uses' in step && step.uses.startsWith('machine.')) hasPowerStep = true
  })
  const usedKeys = new Set(values.map(({ key }) => key))
  return [newMachineInput(hasPowerStep ? 'virtual-machine' : 'android', usedKeys), ...values]
}

export const buildDefinition = ({
  name,
  description,
  tags,
  inputs,
  steps
}: Pick<AutomationFormState, 'name' | 'description' | 'tags' | 'inputs' | 'steps'>): AutomationDefinition => {
  const normalizedSteps = steps.map((step, index) => stepFormToDefinition(step, index))
  const trimmedDescription = description.trim()

  return {
    apiVersion: AUTOMATION_API_VERSION,
    kind: AUTOMATION_KIND,
    metadata: {
      name: name.trim() || 'Automation',
      ...(trimmedDescription ? { description: trimmedDescription } : {}),
      ...(tags.length > 0 ? { tags } : {})
    },
    spec: {
      inputs: withMachine(inputs, normalizedSteps),
      steps: normalizedSteps
    }
  }
}

export const definitionToYaml = (definition: AutomationDefinition) =>
  stringifyYaml(definition, { lineWidth: 0 }).trimEnd()

export const buildYaml = (form: Parameters<typeof buildDefinition>[0]) => definitionToYaml(buildDefinition(form))

const parseObjectJson = (value: string, fallback: Record<string, unknown> = {}) => {
  const parsed: unknown = JSON.parse(value || '{}')
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : fallback
}

export const workflowStepId = (step: AutomationStepForm, index: number) => {
  const prefix = step.kind === 'action' ? stepIdBase(step.uses) : step.kind
  return step.id.trim() || `${prefix}-${index + 1}`
}

const stepFormToDefinition = (step: AutomationStepForm, index: number): AutomationDefinitionStep => {
  if (step.kind === 'action') {
    return {
      id: workflowStepId(step, index),
      uses: step.uses,
      with: getBackendActionInput(step.uses, parseObjectJson(step.withJson), step.uiState ?? {}),
      ...(step.timeoutMs !== undefined && { timeoutMs: step.timeoutMs }),
      ...Object.fromEntries(
        actionOutcomeEntries(step).flatMap(({ key, outcome }) => {
          const value = outcomeFormToDefinition(outcome)
          return value === undefined ? [] : [[key, value]]
        })
      )
    } satisfies AutomationActionStep
  }
  if (step.kind === 'condition') {
    return {
      id: workflowStepId(step, index),
      type: 'condition',
      condition: step.condition,
      then: step.thenSteps.map(stepFormToDefinition),
      ...(step.elseSteps.length > 0 ? { else: step.elseSteps.map(stepFormToDefinition) } : {})
    } satisfies AutomationConditionStep
  }
  if (step.kind === 'switch') {
    return {
      id: workflowStepId(step, index),
      type: 'switch',
      value: step.value,
      cases: step.cases.map(item => ({
        value: item.value,
        steps: item.steps.map(stepFormToDefinition)
      })),
      ...(step.defaultSteps.length > 0 ? { default: step.defaultSteps.map(stepFormToDefinition) } : {})
    } satisfies AutomationSwitchStep
  }
  if (step.kind === 'ref') {
    return {
      id: workflowStepId(step, index),
      type: 'ref',
      target: step.target,
      maxJumps: step.maxJumps
    } satisfies AutomationRefStep
  }
  return {
    id: workflowStepId(step, index),
    type: 'repeat',
    ...(step.mode === 'count' ? { count: step.count } : { while: step.while }),
    maxIterations: step.maxIterations,
    steps: step.steps.map(stepFormToDefinition)
  } satisfies AutomationRepeatStep
}
