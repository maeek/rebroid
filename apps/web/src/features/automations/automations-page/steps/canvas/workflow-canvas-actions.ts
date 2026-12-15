import { createContext, useContext } from 'react'
import type { CanvasNode, StepInsert } from './workflow-canvas-model'
import type { DropTargetStore } from './workflow-canvas-render-state'
import type { AutomationStepForm, AutomationStepOutcomeForm } from '../../editor/builder-utils'
import type { AutomationCommand } from '@/shared/contracts/automation'
import type { AutomationStepOutcomeKey } from '@rebroid/core/automation/definition'

export type StepCanvasNode = Extract<CanvasNode, { kind: 'step' | 'ref' }>

/**
 * What nodes and edges can do. The object never changes, so a node re-renders only when its own data does; each call
 * goes to the canvas's latest handlers.
 */
export interface CanvasActions {
  selectStep: (key: string | null) => void
  moveStep: (node: StepCanvasNode, offset: -1 | 1) => void
  deleteStep: (node: StepCanvasNode) => void
  changeStep: (node: StepCanvasNode, step: AutomationStepForm) => void
  duplicate: (node: StepCanvasNode) => void
  /** Adds a ref after the step, aimed at the step itself, and selects it so its target can be changed. */
  addLoopAfter: (node: StepCanvasNode) => void
  /** Adds a case to a switch, or an "else if" to a condition. */
  addBranch: (node: StepCanvasNode) => void
  /** Sets what happens after an action ends a certain way; undefined restores the default. */
  setOutcome: (stepKey: string, key: AutomationStepOutcomeKey, outcome: AutomationStepOutcomeForm | undefined) => void
  insertChoice: (insert: StepInsert, choice: string) => void
  pasteAt: (insert: StepInsert) => void
  dropTarget: DropTargetStore
}

export type CanvasHandlers = Omit<CanvasActions, 'dropTarget'>

export const CanvasActionsContext = createContext<CanvasActions | null>(null)

/** The step catalog, for the pickers on connections and placeholders. */
export const CanvasCommandsContext = createContext<AutomationCommand[]>([])

export const useCanvasActions = () => {
  const actions = useContext(CanvasActionsContext)
  if (!actions) throw new Error('useCanvasActions must be used inside WorkflowCanvas.')
  return actions
}
