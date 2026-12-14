'use client'

import { createContext, useContext, type ComponentType } from 'react'

/** The device a step is tried on: a managed device that must be running, or an external one on its verified connection. */
export type WorkflowStepToolsTarget = {
  deviceId: string
  attachmentId?: string
  external: boolean
  ready: boolean
}

/**
 * Step tools for a device's Workflows tab. They need the workflow editor's step forms, which the device pages cannot
 * import, so the route provides them.
 */
export type WorkflowStepTools = {
  TrySteps: ComponentType<WorkflowStepToolsTarget>
  RecordSteps: ComponentType<WorkflowStepToolsTarget>
}

export const WorkflowStepToolsContext = createContext<WorkflowStepTools | null>(null)

export const useWorkflowStepTools = () => useContext(WorkflowStepToolsContext)
