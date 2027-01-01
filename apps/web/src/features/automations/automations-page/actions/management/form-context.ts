import { createContext, useContext } from 'react'
import { AutomationInputContext } from '../../steps/value-ref/automation-input-bindings'
import { valueAt, type Path, type Schema, type Values } from './management-schema'
import type { ManagementText } from './management-text'
import type { AutomationStepReferenceOption } from '../../steps/value-ref/automation-value-ref-constants'
import type { WorkflowCommand } from '@/shared/contracts/workflow-steps'

type FormState = {
  command: WorkflowCommand
  /** The schema of the step, which holds what parts of it refer to. */
  root: Schema
  values: Values
  /** Undefined takes the field out of the step. */
  change: (path: Path, next: unknown) => void
  /** Sets several fields at once. */
  replace: (next: Record<string, unknown>) => void
  text: ManagementText
}

export const FormStateContext = createContext<FormState | null>(null)

const noSteps: readonly AutomationStepReferenceOption[] = []

export const useFormState = () => {
  const state = useContext(FormStateContext)
  const around = useContext(AutomationInputContext)
  if (!state) throw new Error('A field of a management step is outside of its form.')
  return { ...state, stepOptions: around?.stepOptions ?? noSteps }
}

export const useFieldValue = (path: Path) => {
  const { values, change } = useFormState()
  return [valueAt(values, path), (next: unknown) => change(path, next)] as const
}
