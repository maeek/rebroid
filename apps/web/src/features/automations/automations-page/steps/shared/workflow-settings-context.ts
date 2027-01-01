import { createContext, useContext } from 'react'
import type { AutomationDefinition } from '@rebroid/core/automation/definition'

type WorkflowSettings = {
  /** The open workflow as it would be saved, or null while a step cannot be written. */
  definition: AutomationDefinition | null
  /** Changes it as a whole, in one step of undo. For settings that are steps of the workflow. */
  edit: (change: (definition: AutomationDefinition) => AutomationDefinition) => void
}

export const WorkflowSettingsContext = createContext<WorkflowSettings>({ definition: null, edit: () => undefined })

export const useWorkflowSettings = () => useContext(WorkflowSettingsContext)
