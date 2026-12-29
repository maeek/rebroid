import type { ReactNode } from 'react'
import { WorkflowStepToolsProvider } from '@/features/automations/step-trial/workflow-step-tools-provider'
import { WorkspaceFrameEntry } from '@/features/container-workspaces/workspace/workspace-page-entry'

export default function ContainerWorkspaceLayout({
  children,
  params
}: {
  children: ReactNode
  params: Promise<{ id: string }>
}) {
  return (
    <WorkflowStepToolsProvider>
      <WorkspaceFrameEntry params={params}>{children}</WorkspaceFrameEntry>
    </WorkflowStepToolsProvider>
  )
}
