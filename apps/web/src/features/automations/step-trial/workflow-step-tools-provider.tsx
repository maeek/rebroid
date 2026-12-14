'use client'

import type { ReactNode } from 'react'
import { WorkflowStepToolsContext, type WorkflowStepTools } from '@/shared/ui/automation/workflow-step-tools'
import { WorkflowStepRecorder } from './workflow-step-recorder'
import { WorkflowStepTrial } from './workflow-step-trial'

const tools: WorkflowStepTools = { TrySteps: WorkflowStepTrial, RecordSteps: WorkflowStepRecorder }

/** Gives a device page's Workflows tab the step tools built on the workflow editor's step forms. */
export const WorkflowStepToolsProvider = ({ children }: { children: ReactNode }) => (
  <WorkflowStepToolsContext.Provider value={tools}>{children}</WorkflowStepToolsContext.Provider>
)
