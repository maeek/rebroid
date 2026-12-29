'use client'

import { createContext, useContext, type ComponentType } from 'react'
import type { ContainerWorkspaceTargetRef, VirtualMachineTargetRef } from '@rebroid/core/automation/targets'

/** The device a step is tried on: a managed device that must be running, or an external one on its verified connection. */
export type WorkflowStepToolsDevice = {
  deviceId: string
  attachmentId?: string
  external: boolean
  ready: boolean
}

/** The machine a step is tried on. Steps switch the other machines, so those do not have to run already. */
export type WorkflowStepToolsTarget = WorkflowStepToolsDevice | VirtualMachineTargetRef | ContainerWorkspaceTargetRef

/**
 * Step tools for a machine's Workflows tab. They need the workflow editor's step forms, which the machine pages cannot
 * import, so the route provides them.
 */
export type WorkflowStepTools = {
  TrySteps: ComponentType<WorkflowStepToolsTarget>
  RecordSteps: ComponentType<WorkflowStepToolsDevice>
}

export const WorkflowStepToolsContext = createContext<WorkflowStepTools | null>(null)

export const useWorkflowStepTools = () => useContext(WorkflowStepToolsContext)
