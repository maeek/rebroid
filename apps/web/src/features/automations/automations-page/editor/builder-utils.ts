import { AUTOMATION_API_VERSION, AUTOMATION_KIND, AUTOMATION_STEP_OUTCOMES } from '@rebroid/core/automation/definition'
import { newMachineInput } from '@rebroid/core/automation/definition-upgrade'
import { worksOnType, type WorkflowMachineType } from '@rebroid/core/automation/machine-types'
import { machineInputs, resourceInputs, valueInputs } from '@rebroid/core/automation/workflow-inputs'
import { stringify as stringifyYaml } from 'yaml'
import { getActionUiStateFromInput, getDefaultActionInput, normalizeActionInput } from '../actions/action-registry'
import { actionOutcomeEntries, isOutcomeBranch, nestedListsForStep } from '../steps/tree/step-branches'
import type {
  AutomationStepForm,
  AutomationActionStepForm,
  AutomationConditionStepForm,
  AutomationSwitchStepForm,
  AutomationRepeatStepForm,
  AutomationRefStepForm,
  AutomationMachinesStepForm,
  AutomationAlwaysStepForm,
  AutomationStepOutcomeForm,
  AutomationStepOutcomesForm
} from './step-form'
import type { Automation, AutomationCommand } from '@/shared/contracts/automation'
import type {
  AutomationActionStep,
  AutomationAlwaysStep,
  AutomationConditionStep,
  AutomationDefinition,
  AutomationDefinitionStep,
  AutomationConditionExpression,
  AutomationMachinesStep,
  AutomationRefStep,
  AutomationRepeatStep,
  AutomationSwitchStep,
  AutomationStepOutcome,
  AutomationTag,
  WorkflowInputDeclaration
} from '@rebroid/core/automation/definition'

export interface AutomationFormState {
  /** The machine, the objects to pick and the text and secret values. */
  inputs: WorkflowInputDeclaration[]
  id: string | null
  name: string
  description: string
  tags: AutomationTag[]
  steps: AutomationStepForm[]
  /** Keys of the workflow that this editor does not know. They go back as they came. */
  rest?: { metadata: Record<string, unknown>; spec: Record<string, unknown> }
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

/** The step a new workflow starts with: waking the device or starting the machine. */
export const firstWorkflowAction = (commands: readonly AutomationCommand[], type: WorkflowMachineType) => {
  const offered = commands.filter(({ needs }) => worksOnType(type, needs))
  return (
    offered.find(command => command.uses === 'android.viewerCommand') ??
    offered.find(command => command.uses === 'machine.start') ??
    offered[0] ??
    null
  )
}

export const defaultForm = (
  action: string | AutomationCommand | null = 'android.viewerCommand',
  name = 'New workflow',
  /** Null for a workflow without a machine. */
  type: WorkflowMachineType | null = 'android'
): AutomationFormState => ({
  inputs: type === null ? [] : [newMachineInput(type)],
  id: null,
  name,
  description: '',
  tags: [],
  steps: action ? [defaultStep(action, 1, 'spec.steps[0]')] : []
})

/** True in every run, until somebody says what it is about. A run on a machine knows its name, every run its date. */
const defaultConditionExpression = (): AutomationConditionExpression => ({
  groups: [{ conditions: [{ value: { source: 'runContext', key: 'run.date' }, operator: 'exists' }] }]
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
  value: { source: 'runContext', key: 'trigger' },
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

/** Runs steps on machines that are not picked yet, or on one that an earlier step made. */
export const defaultMachinesStep = (
  machineType: WorkflowMachineType,
  index = 1,
  on: AutomationMachinesStepForm['on'] = []
): AutomationMachinesStepForm => ({
  kind: 'machines',
  clientKey: createClientKey(),
  id: `on-machines-${index}`,
  machineType,
  on,
  steps: []
})

export const defaultAlwaysStep = (steps: AutomationStepForm[] = []): AutomationAlwaysStepForm => ({
  kind: 'always',
  clientKey: createClientKey(),
  id: 'end',
  steps
})

/** The keys of an object that are not among those the editor knows. Undefined when there are none. */
const restOf = (value: object, known: readonly string[]) => {
  const rest = Object.entries(value).filter(([key, item]) => !known.includes(key) && item !== undefined)
  return rest.length > 0 ? Object.fromEntries(rest) : undefined
}

const knownStepKeys: Record<AutomationStepForm['kind'], readonly string[]> = {
  action: ['uses', 'with', 'keep', 'timeoutMs', ...AUTOMATION_STEP_OUTCOMES],
  condition: ['type', 'condition', 'then', 'else'],
  switch: ['type', 'value', 'cases', 'default'],
  repeat: ['type', 'count', 'while', 'forEach', 'maxIterations', 'steps'],
  ref: ['type', 'target', 'maxJumps'],
  machines: ['type', 'machineType', 'on', 'startIfNeeded', 'whenBusy', 'onMachineFailure', 'steps'],
  always: ['type', 'steps']
}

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
      nestedListsForStep(step).forEach(branch => collectKeys(branch.steps))
    }
  }
  collectKeys(previousSteps)
  const resolveKey: StepClientKey = (stepId, path) => {
    const existingKey = keyByStepId.get(stepId)
    // Two steps with one id are a mistake to fix, and never one step twice.
    keyByStepId.delete(stepId)
    if (existingKey) return existingKey
    return createClientKey(usedKeys.has(path) ? undefined : path)
  }

  const metadata = restOf(definition.metadata, ['name', 'description', 'tags'])
  const spec = restOf(definition.spec, ['inputs', 'steps'])

  return {
    id,
    ...((metadata || spec) && { rest: { metadata: metadata ?? {}, spec: spec ?? {} } }),
    inputs: definition.spec.inputs ?? [],
    name: definition.metadata.name,
    description: definition.metadata.description ?? '',
    tags: definition.metadata.tags ?? [],
    steps: definition.spec.steps.map((step, index) => stepToForm(step, `spec.steps[${index}]`, resolveKey))
  }
}

export const automationToForm = (automation: Automation): AutomationFormState =>
  definitionToForm(automation.definition, automation.id)

type StepClientKey = (id: string, path: string) => string

const stepToForm = (step: AutomationDefinitionStep, path: string, resolveKey: StepClientKey): AutomationStepForm => {
  const clientKey = resolveKey(step.id, path)
  const list = (steps: AutomationDefinitionStep[] | undefined, key: string) =>
    (steps ?? []).map((item, index) => stepToForm(item, `${path}.${key}[${index}]`, resolveKey))
  const kind = 'uses' in step ? 'action' : step.type
  const rest = restOf(step, ['id', 'name', ...knownStepKeys[kind]])
  const shared = { clientKey, id: step.id, ...(step.name && { name: step.name }), ...(rest && { rest }) }

  if ('uses' in step) {
    const input = normalizeActionInput(step.uses, step.with ?? {})
    const outcomes: AutomationStepOutcomesForm = {}
    for (const key of AUTOMATION_STEP_OUTCOMES) {
      const outcome = step[key]
      if (outcome === undefined) continue
      outcomes[key] = typeof outcome === 'string' ? outcome : { steps: list(outcome.steps, `${key}.steps`) }
    }
    return {
      kind: 'action',
      ...shared,
      uses: step.uses,
      withJson: JSON.stringify(input, null, 2),
      uiState: getActionUiStateFromInput(step.uses, input),
      ...(step.keep && { keep: step.keep }),
      ...(step.timeoutMs !== undefined && { timeoutMs: step.timeoutMs }),
      ...(Object.keys(outcomes).length > 0 && { outcomes })
    }
  }

  switch (step.type) {
    case 'condition':
      return {
        kind: 'condition',
        ...shared,
        condition: step.condition,
        thenSteps: list(step.then, 'then'),
        elseSteps: list(step.else, 'else')
      }
    case 'switch':
      return {
        kind: 'switch',
        ...shared,
        value: step.value,
        cases: step.cases.map((item, index) => ({
          clientKey: createClientKey(`${clientKey}.cases[${index}]`),
          value: item.value,
          steps: list(item.steps, `cases[${index}].steps`)
        })),
        defaultSteps: list(step.default, 'default')
      }
    case 'ref':
      return { kind: 'ref', ...shared, target: step.target, maxJumps: step.maxJumps }
    case 'machines':
      return {
        kind: 'machines',
        ...shared,
        machineType: step.machineType,
        on: step.on,
        ...(step.startIfNeeded !== undefined && { startIfNeeded: step.startIfNeeded }),
        ...(step.whenBusy && { whenBusy: step.whenBusy }),
        ...(step.onMachineFailure && { onMachineFailure: step.onMachineFailure }),
        steps: list(step.steps, 'steps')
      }
    case 'always':
      return { kind: 'always', ...shared, steps: list(step.steps, 'steps') }
    case 'repeat':
      return {
        kind: 'repeat',
        ...shared,
        mode: repeatModeOf(step),
        count: step.count ?? 1,
        while: step.while ?? defaultConditionExpression(),
        ...(step.forEach && { forEach: step.forEach }),
        maxIterations: step.maxIterations,
        steps: list(step.steps, 'steps')
      }
  }
}

const repeatModeOf = (step: AutomationRepeatStep): AutomationRepeatStepForm['mode'] => {
  if (step.forEach) return 'forEach'
  return step.count === undefined ? 'while' : 'count'
}

/** A block that always runs at the end is nothing without steps, so it is left out until it has one. */
const listToDefinition = (steps: readonly AutomationStepForm[]): AutomationDefinitionStep[] =>
  steps.filter(step => step.kind !== 'always' || step.steps.length > 0).map(stepFormToDefinition)

/** A branch with no steps yet is left out, so the outcome keeps its default until steps are added. */
const outcomeFormToDefinition = (outcome: AutomationStepOutcomeForm): AutomationStepOutcome | undefined => {
  if (!isOutcomeBranch(outcome)) return outcome
  return outcome.steps.length ? { steps: outcome.steps.map(stepFormToDefinition) } : undefined
}

export const buildDefinition = ({
  name,
  description,
  tags,
  inputs,
  steps,
  rest
}: Pick<AutomationFormState, 'name' | 'description' | 'tags' | 'inputs' | 'steps' | 'rest'>): AutomationDefinition => {
  const trimmedDescription = description.trim()

  return {
    apiVersion: AUTOMATION_API_VERSION,
    kind: AUTOMATION_KIND,
    metadata: {
      name: name.trim() || 'Automation',
      ...(trimmedDescription ? { description: trimmedDescription } : {}),
      ...(tags.length > 0 ? { tags } : {}),
      ...rest?.metadata
    },
    spec: {
      inputs: [...machineInputs(inputs), ...resourceInputs(inputs), ...valueInputs(inputs)],
      steps: listToDefinition(steps),
      ...rest?.spec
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

const repeatSetting = (step: AutomationRepeatStepForm): Pick<AutomationRepeatStep, 'count' | 'while' | 'forEach'> => {
  if (step.mode === 'count') return { count: step.count }
  return step.mode === 'while' ? { while: step.while } : { forEach: step.forEach ?? { items: [] } }
}

const stepFormToDefinition = (step: AutomationStepForm, index: number): AutomationDefinitionStep => {
  const name = step.name?.trim()
  const shared = { id: workflowStepId(step, index), ...(name && { name }) }
  switch (step.kind) {
    case 'action':
      return {
        ...shared,
        uses: step.uses,
        with: normalizeActionInput(step.uses, parseObjectJson(step.withJson)),
        ...(step.keep && { keep: step.keep }),
        ...(step.timeoutMs !== undefined && { timeoutMs: step.timeoutMs }),
        ...Object.fromEntries(
          actionOutcomeEntries(step).flatMap(({ key, outcome }) => {
            const value = outcomeFormToDefinition(outcome)
            return value === undefined ? [] : [[key, value]]
          })
        ),
        ...step.rest
      } satisfies AutomationActionStep
    case 'condition':
      return {
        ...shared,
        type: 'condition',
        condition: step.condition,
        then: step.thenSteps.map(stepFormToDefinition),
        ...(step.elseSteps.length > 0 ? { else: step.elseSteps.map(stepFormToDefinition) } : {}),
        ...step.rest
      } satisfies AutomationConditionStep
    case 'switch':
      return {
        ...shared,
        type: 'switch',
        value: step.value,
        cases: step.cases.map(item => ({ value: item.value, steps: item.steps.map(stepFormToDefinition) })),
        ...(step.defaultSteps.length > 0 ? { default: step.defaultSteps.map(stepFormToDefinition) } : {}),
        ...step.rest
      } satisfies AutomationSwitchStep
    case 'ref':
      return {
        ...shared,
        type: 'ref',
        target: step.target,
        maxJumps: step.maxJumps,
        ...step.rest
      } satisfies AutomationRefStep
    case 'machines':
      return {
        ...shared,
        type: 'machines',
        machineType: step.machineType,
        on: step.on,
        ...(step.startIfNeeded && { startIfNeeded: true }),
        ...(step.whenBusy && { whenBusy: step.whenBusy }),
        ...(step.onMachineFailure && { onMachineFailure: step.onMachineFailure }),
        steps: listToDefinition(step.steps),
        ...step.rest
      } satisfies AutomationMachinesStep
    case 'always':
      return {
        ...shared,
        type: 'always',
        steps: step.steps.map(stepFormToDefinition),
        ...step.rest
      } satisfies AutomationAlwaysStep
    case 'repeat':
      return {
        ...shared,
        type: 'repeat',
        ...repeatSetting(step),
        maxIterations: step.maxIterations,
        steps: step.steps.map(stepFormToDefinition),
        ...step.rest
      } satisfies AutomationRepeatStep
  }
}
