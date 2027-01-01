import { controlStepOutputs, forEachOutputs } from '@rebroid/core/automation/metadata'
import { workflowStepId } from '../../editor/builder-utils'
import { nestedListsForStep } from '../tree/step-branches'
import type { AutomationForEachForm, AutomationStepForm } from '../../editor/step-form'
import type { AutomationCommand } from '@/shared/contracts/automation'
import type { AutomationCommandOutput, AutomationValueRef } from '@rebroid/core/automation/definition'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

type Outputs = readonly AutomationCommandOutput[]

/** A step whose results another one can read. `outputs` is null when nothing is known about them. */
export type ValueSource = { step: AutomationStepForm; outputs: Outputs | null }

type Values = ReadonlyMap<string, ValueSource>

/** Where a step is, for what it can read there and on what it runs. */
export type StepPlace = {
  values: Values
  /** The client keys of the blocks around it. */
  ancestors: string[]
  /** Whether it always runs at the end, where it can read how the run went. */
  atEnd: boolean
  /** The type of the machines of the block around it. Undefined outside of one. */
  blockType: WorkflowMachineType | undefined
}

/** What the step makes, or null for an unknown step. */
const outputsOf = (step: AutomationStepForm, commandByUses: ReadonlyMap<string, AutomationCommand>) =>
  step.kind === 'action'
    ? (commandByUses.get(step.uses)?.outputs ?? null)
    : (controlStepOutputs[`flow.${step.kind}`] ?? [])

const plainTypes = ['string', 'number', 'boolean'] as const

/** What is known about the entries of a list. */
export const entriesOf = (items: AutomationForEachForm['items'], values: Values) => {
  if (Array.isArray(items)) return { item: plainTypes.find(type => items.every(entry => typeof entry === type)) }
  return outputOf(items, values) ?? {}
}

/** The result that a reference names, if it is known. */
export const outputOf = (ref: AutomationValueRef, values: Values) =>
  ref.source === 'stepOutput'
    ? values.get(ref.stepId)?.outputs?.find(output => output.key === ref.outputKey)
    : undefined

/** What the steps inside a block can read of it. */
const insideOf = (step: AutomationStepForm, outputs: Outputs | null, values: Values): ValueSource | null => {
  if (step.kind === 'action' || step.kind === 'condition' || step.kind === 'switch') return { step, outputs }
  if (step.kind === 'repeat' && step.mode === 'forEach')
    return { step, outputs: forEachOutputs(step.forEach ? entriesOf(step.forEach.items, values) : {}) }
  return null
}

/**
 * Visits every step with the results it can read, by the rules that the server checks a workflow with. Returning true
 * ends the visit.
 */
export const visitStepValues = (
  steps: AutomationStepForm[],
  commandByUses: ReadonlyMap<string, AutomationCommand>,
  visit: (step: AutomationStepForm, id: string, place: StepPlace) => boolean | void
) => {
  /** Adds what steps make, also those in branches and loops. Steps on the machines of a block are runs of their own. */
  const addAll = (list: AutomationStepForm[], values: Map<string, ValueSource>) => {
    for (const [index, step] of list.entries()) {
      values.set(workflowStepId(step, index), { step, outputs: outputsOf(step, commandByUses) })
      if (step.kind !== 'machines') for (const branch of nestedListsForStep(step)) addAll(branch.steps, values)
    }
  }

  const visitList = (list: AutomationStepForm[], place: StepPlace): boolean => {
    const values = new Map(place.values)
    for (const [index, step] of list.entries()) {
      const id = workflowStepId(step, index)
      const outputs = outputsOf(step, commandByUses)
      if (step.kind === 'always') addAll(list.slice(0, index), values)
      const own = new Map(values)
      // It is asked before each round, so it can read the round before.
      if (step.kind === 'repeat' && step.mode === 'while')
        for (const [position, item] of step.steps.entries())
          own.set(workflowStepId(item, position), { step: item, outputs: outputsOf(item, commandByUses) })
      const atEnd = place.atEnd || step.kind === 'always'
      if (visit(step, id, { ...place, values: own, atEnd })) return true
      const inside = new Map(values)
      const source = insideOf(step, outputs, values)
      if (source) inside.set(id, source)
      const isBlock = step.kind === 'machines'
      for (const branch of nestedListsForStep(step)) {
        const ended = visitList(branch.steps, {
          values: inside,
          ancestors: [...place.ancestors, step.clientKey],
          atEnd: atEnd && !isBlock,
          blockType: isBlock ? step.machineType : place.blockType
        })
        if (ended) return true
      }
      values.set(id, { step, outputs })
    }
    return false
  }

  visitList(steps, { values: new Map(), ancestors: [], atEnd: false, blockType: undefined })
}

/** Where a step is, or null when it is not in the workflow. */
export const placeOf = (
  steps: AutomationStepForm[],
  commandByUses: ReadonlyMap<string, AutomationCommand>,
  clientKey: string
) => {
  let found: StepPlace | null = null
  visitStepValues(steps, commandByUses, (step, _id, place) => {
    if (step.clientKey !== clientKey) return false
    found = place
    return true
  })
  return found as StepPlace | null
}
