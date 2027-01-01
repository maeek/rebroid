import { automationJumpTargets } from '@rebroid/core/automation/definition'
import { workflowStepId } from '../../editor/builder-utils'
import { mapStepBranches, nestedListsForStep } from './step-branches'
import type { AutomationMachinesStepForm, AutomationStepForm } from '../../editor/step-form'

export const ROOT_STEP_LIST_ID = 'root'

type StepLocation = {
  listId: string
  index: number
}

/** Visits every step with the id it will be saved with. Steps of a block on machines come with that block. */
export const visitSteps = (
  steps: AutomationStepForm[],
  visit: (step: AutomationStepForm, id: string, block: AutomationMachinesStepForm | undefined) => void,
  block?: AutomationMachinesStepForm
) => {
  for (const [index, step] of steps.entries()) {
    visit(step, workflowStepId(step, index), block)
    const inside = step.kind === 'machines' ? step : block
    for (const branch of nestedListsForStep(step)) visitSteps(branch.steps, visit, inside)
  }
}

export const mapAutomationSteps = (
  steps: AutomationStepForm[],
  transform: (step: AutomationStepForm) => AutomationStepForm
): AutomationStepForm[] =>
  steps.map(step => mapStepBranches(transform(step), list => mapAutomationSteps(list, transform)))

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

/** The steps that always run at the end come last, wherever an edit puts the others. */
const withEndLast = (list: AutomationStepForm[]) => {
  const index = list.findIndex(step => step.kind === 'always')
  return index === -1 || index === list.length - 1
    ? list
    : [...list.slice(0, index), ...list.slice(index + 1), list[index]]
}

export const updateStepList = (
  steps: AutomationStepForm[],
  listId: string,
  change: (list: AutomationStepForm[]) => AutomationStepForm[]
): AutomationStepForm[] => {
  const mapper = (list: AutomationStepForm[]) => withEndLast(change(list))
  if (listId === ROOT_STEP_LIST_ID) return mapper(steps)

  return steps.map(step => {
    const holdsList = nestedListsForStep(step).some(({ id }) => id === listId)
    return mapStepBranches(step, (list, id) => {
      if (id === listId) return mapper(list)
      return holdsList ? list : updateStepList(list, listId, change)
    })
  })
}

export const replaceStepInList = (
  steps: AutomationStepForm[],
  listId: string,
  index: number,
  nextStep: AutomationStepForm
) => updateStepList(steps, listId, list => list.map((step, itemIndex) => (itemIndex === index ? nextStep : step)))

/** How many steps of a list can change places: all but the block that always runs at the end. */
export const movableLength = (list: readonly AutomationStepForm[]) =>
  list.at(-1)?.kind === 'always' ? list.length - 1 : list.length

/** Swaps a step with its neighbour in the same list; a step at either end stays put. */
export const moveStepByOffset = (steps: AutomationStepForm[], listId: string, stepId: string, offset: -1 | 1) => {
  const source = findStepLocation(steps, stepId)
  const list = stepListById(steps, listId)
  const target = (source?.index ?? -1) + offset
  if (!source || source.listId !== listId || !list || target < 0 || target >= movableLength(list)) return steps
  if (source.index >= movableLength(list)) return steps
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
  visitSteps(steps, (step, id) => {
    if (step.clientKey !== clientKey) ids.add(id)
  })
  return ids
}

type FormStepTree = { id: string; closed: boolean; children: FormStepTree[][] }

/** For each step, keyed by client key, the steps a ref placed there may jump back to, in workflow order. */
export const formJumpTargets = (steps: AutomationStepForm[]) => {
  const byKey = new Map<string, { step: AutomationStepForm; id: string }>()
  visitSteps(steps, (step, id) => {
    byKey.set(step.clientKey, { step, id })
  })
  const toTree = (list: AutomationStepForm[]): FormStepTree[] =>
    list.map(step => ({
      id: step.clientKey,
      closed: step.kind === 'machines' || step.kind === 'always',
      children: nestedListsForStep(step).map(branch => toTree(branch.steps))
    }))
  const targets = new Map<string, Array<{ step: AutomationStepForm; id: string }>>()
  for (const [key, available] of automationJumpTargets(toTree(steps))) {
    targets.set(
      key,
      Array.from(available, target => byKey.get(target)).filter(target => target !== undefined)
    )
  }
  return targets
}
