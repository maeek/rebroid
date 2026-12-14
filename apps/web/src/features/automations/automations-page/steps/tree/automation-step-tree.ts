import { automationJumpTargets, forkAutomationStepScope } from '@rebroid/core/automation/definition'
import {
  actionOutcomeEntries,
  isOutcomeBranch,
  workflowStepId,
  type AutomationActionStepForm,
  type AutomationStepForm,
  type AutomationStepOutcomeForm
} from '../../editor/builder-utils'
import type { AutomationStepOutcomeKey } from '@rebroid/core/automation/definition'

export const ROOT_STEP_LIST_ID = 'root'

type StepLocation = {
  listId: string
  index: number
}

export const nestedListsForStep = (step: AutomationStepForm): Array<{ id: string; steps: AutomationStepForm[] }> => {
  if (step.kind === 'condition') {
    return [
      { id: `${step.clientKey}:then`, steps: step.thenSteps },
      { id: `${step.clientKey}:else`, steps: step.elseSteps }
    ]
  }
  if (step.kind === 'switch') {
    return [
      ...step.cases.map(item => ({ id: `${step.clientKey}:case:${item.clientKey}`, steps: item.steps })),
      { id: `${step.clientKey}:default`, steps: step.defaultSteps }
    ]
  }
  if (step.kind === 'repeat') {
    return [{ id: `${step.clientKey}:steps`, steps: step.steps }]
  }
  if (step.kind === 'action') {
    return actionOutcomeEntries(step).flatMap(({ key, outcome }) =>
      isOutcomeBranch(outcome) ? [{ id: outcomeListId(step.clientKey, key), steps: outcome.steps }] : []
    )
  }
  return []
}

/** The list ID of an action's outcome branch. */
export const outcomeListId = (clientKey: string, key: AutomationStepOutcomeKey) => `${clientKey}:${key}`

const mapOutcomeBranches = (
  step: AutomationActionStepForm,
  map: (steps: AutomationStepForm[], listId: string) => AutomationStepForm[]
): AutomationActionStepForm => {
  if (!step.outcomes) return step
  const outcomes = Object.fromEntries(
    actionOutcomeEntries(step).map(({ key, outcome }): [AutomationStepOutcomeKey, AutomationStepOutcomeForm] => [
      key,
      isOutcomeBranch(outcome) ? { steps: map(outcome.steps, outcomeListId(step.clientKey, key)) } : outcome
    ])
  )
  return { ...step, outcomes }
}

export const visitStepScopes = (
  steps: AutomationStepForm[],
  visit: (
    step: AutomationStepForm,
    id: string,
    scope: ReadonlyMap<string, AutomationStepForm>,
    ancestors: string[]
  ) => boolean | void
) => {
  const visitList = (
    items: AutomationStepForm[],
    inherited: ReadonlyMap<string, AutomationStepForm>,
    ancestors: string[]
  ): boolean => {
    const scope = new Map(inherited)
    for (const [index, step] of items.entries()) {
      const id = workflowStepId(step, index)
      if (visit(step, id, scope, ancestors)) return true
      for (const branch of nestedListsForStep(step)) {
        const branchScope = forkAutomationStepScope(scope, { id, kind: step.kind, outputs: step })
        if (visitList(branch.steps, branchScope, [...ancestors, step.clientKey])) return true
      }
      scope.set(id, step)
    }
    return false
  }

  visitList(steps, new Map(), [])
}

export const mapAutomationSteps = (
  steps: AutomationStepForm[],
  transform: (step: AutomationStepForm) => AutomationStepForm
): AutomationStepForm[] =>
  steps.map(original => {
    const step = transform(original)
    if (step.kind === 'condition') {
      return {
        ...step,
        thenSteps: mapAutomationSteps(step.thenSteps, transform),
        elseSteps: mapAutomationSteps(step.elseSteps, transform)
      }
    }
    if (step.kind === 'switch') {
      return {
        ...step,
        cases: step.cases.map(item => ({
          ...item,
          steps: mapAutomationSteps(item.steps, transform)
        })),
        defaultSteps: mapAutomationSteps(step.defaultSteps, transform)
      }
    }
    if (step.kind === 'repeat') {
      return {
        ...step,
        steps: mapAutomationSteps(step.steps, transform)
      }
    }
    if (step.kind === 'action') return mapOutcomeBranches(step, list => mapAutomationSteps(list, transform))
    return step
  })

const collectListRefs = (steps: AutomationStepForm[], map = new Map<string, AutomationStepForm[]>()) => {
  map.set(ROOT_STEP_LIST_ID, steps)
  const visit = (list: AutomationStepForm[]) => {
    for (const step of list) {
      for (const nested of nestedListsForStep(step)) {
        map.set(nested.id, nested.steps)
        visit(nested.steps)
      }
    }
  }
  visit(steps)
  return map
}

/** The live array for a list ID, such as a branch, or null when no list has it. */
export const stepListById = (steps: AutomationStepForm[], listId: string) => collectListRefs(steps).get(listId) ?? null

const findStep = (steps: AutomationStepForm[], stepId: string) => {
  const visit = (
    list: AutomationStepForm[],
    listId: string
  ): { step: AutomationStepForm; location: StepLocation } | null => {
    const index = list.findIndex(step => step.clientKey === stepId)
    if (index !== -1) return { step: list[index], location: { listId, index } }

    for (const step of list) {
      for (const nested of nestedListsForStep(step)) {
        const found = visit(nested.steps, nested.id)
        if (found) return found
      }
    }

    return null
  }

  return visit(steps, ROOT_STEP_LIST_ID)
}

export const findStepLocation = (steps: AutomationStepForm[], stepId: string) =>
  findStep(steps, stepId)?.location ?? null

export const findStepById = (steps: AutomationStepForm[], stepId: string) => findStep(steps, stepId)?.step ?? null

export const updateStepList = (
  steps: AutomationStepForm[],
  listId: string,
  mapper: (list: AutomationStepForm[]) => AutomationStepForm[]
): AutomationStepForm[] => {
  if (listId === ROOT_STEP_LIST_ID) return mapper(steps)

  return steps.map(step => {
    if (step.kind === 'condition') {
      if (`${step.clientKey}:then` === listId) return { ...step, thenSteps: mapper(step.thenSteps) }
      if (`${step.clientKey}:else` === listId) return { ...step, elseSteps: mapper(step.elseSteps) }
      return {
        ...step,
        thenSteps: updateStepList(step.thenSteps, listId, mapper),
        elseSteps: updateStepList(step.elseSteps, listId, mapper)
      }
    }
    if (step.kind === 'switch') {
      return {
        ...step,
        cases: step.cases.map(item =>
          `${step.clientKey}:case:${item.clientKey}` === listId
            ? { ...item, steps: mapper(item.steps) }
            : { ...item, steps: updateStepList(item.steps, listId, mapper) }
        ),
        defaultSteps:
          `${step.clientKey}:default` === listId
            ? mapper(step.defaultSteps)
            : updateStepList(step.defaultSteps, listId, mapper)
      }
    }
    if (step.kind === 'repeat') {
      if (`${step.clientKey}:steps` === listId) return { ...step, steps: mapper(step.steps) }
      return { ...step, steps: updateStepList(step.steps, listId, mapper) }
    }
    if (step.kind === 'action') {
      return mapOutcomeBranches(step, (list, id) =>
        id === listId ? mapper(list) : updateStepList(list, listId, mapper)
      )
    }
    return step
  })
}

export const replaceStepInList = (
  steps: AutomationStepForm[],
  listId: string,
  index: number,
  nextStep: AutomationStepForm
) => updateStepList(steps, listId, list => list.map((step, itemIndex) => (itemIndex === index ? nextStep : step)))

/** Swaps a step with its neighbour in the same list; a step at either end stays put. */
export const moveStepByOffset = (steps: AutomationStepForm[], listId: string, stepId: string, offset: -1 | 1) => {
  const source = findStepLocation(steps, stepId)
  const list = stepListById(steps, listId)
  const target = (source?.index ?? -1) + offset
  if (!source || source.listId !== listId || !list || target < 0 || target >= list.length) return steps
  return updateStepList(steps, listId, items =>
    items.map((step, index) => {
      if (index === source.index) return items[target] ?? step
      if (index === target) return items[source.index] ?? step
      return step
    })
  )
}

/** The IDs every step except the given one will be saved with, generated IDs included. */
export const otherStepIds = (steps: AutomationStepForm[], clientKey: string) => {
  const ids = new Set<string>()
  visitStepScopes(steps, (step, id) => {
    if (step.clientKey !== clientKey) ids.add(id)
  })
  return ids
}

type FormStepTree = { id: string; children: FormStepTree[][] }

/** For each step, keyed by client key, the steps a ref placed there may jump back to, in workflow order. */
export const formJumpTargets = (steps: AutomationStepForm[]) => {
  const byKey = new Map<string, { step: AutomationStepForm; id: string }>()
  visitStepScopes(steps, (step, id) => {
    byKey.set(step.clientKey, { step, id })
  })
  const toTree = (list: AutomationStepForm[]): FormStepTree[] =>
    list.map(step => ({ id: step.clientKey, children: nestedListsForStep(step).map(branch => toTree(branch.steps)) }))
  const targets = new Map<string, Array<{ step: AutomationStepForm; id: string }>>()
  for (const [key, available] of automationJumpTargets(toTree(steps))) {
    targets.set(
      key,
      Array.from(available, target => byKey.get(target)).filter(target => target !== undefined)
    )
  }
  return targets
}
