import { movableLength, ROOT_STEP_LIST_ID } from './automation-step-tree'
import { nestedListsForStep } from './step-branches'
import type { AutomationStepForm } from '../../editor/step-form'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

/** What the place of a list means for the steps in it. */
export type ListPlace = {
  /** The type of the block on machines around it. Undefined outside of one. */
  blockType?: WorkflowMachineType
  /** Blocks on machines do not nest. */
  onMachines: boolean
  /** Steps that always run at the end can read how the run went. */
  atEnd: boolean
  /** The list that a block for the end goes to: of the workflow, or of the block on machines. */
  endListId: string
  /** That list has no such block yet. */
  takesEnd: boolean
}

const hasEnd = (steps: readonly AutomationStepForm[]) => movableLength(steps) < steps.length

/** The place of every list of the workflow, by its ID. */
export const listPlaces = (steps: AutomationStepForm[]): ReadonlyMap<string, ListPlace> => {
  const places = new Map<string, ListPlace>()
  const visit = (list: AutomationStepForm[], listId: string, place: ListPlace) => {
    places.set(listId, place)
    for (const step of list)
      for (const nested of nestedListsForStep(step)) {
        if (step.kind === 'machines')
          visit(nested.steps, nested.id, {
            blockType: step.machineType,
            onMachines: true,
            atEnd: false,
            endListId: nested.id,
            takesEnd: !hasEnd(nested.steps)
          })
        else visit(nested.steps, nested.id, step.kind === 'always' ? { ...place, atEnd: true } : place)
      }
  }
  visit(steps, ROOT_STEP_LIST_ID, {
    onMachines: false,
    atEnd: false,
    endListId: ROOT_STEP_LIST_ID,
    takesEnd: !hasEnd(steps)
  })
  return places
}

export const samePlace = (left: ListPlace | undefined, right: ListPlace | undefined) =>
  left?.blockType === right?.blockType &&
  left?.onMachines === right?.onMachines &&
  left?.atEnd === right?.atEnd &&
  left?.takesEnd === right?.takesEnd &&
  left?.endListId === right?.endListId
