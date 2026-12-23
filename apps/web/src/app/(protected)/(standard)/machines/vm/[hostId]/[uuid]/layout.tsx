import type { ReactNode } from 'react'
import { WorkflowStepToolsProvider } from '@/features/automations/step-trial/workflow-step-tools-provider'
import { VirtualMachineFrameEntry } from '@/features/virtual-machines/machine/machine-page-entry'

export default function VirtualMachineLayout({
  children,
  params
}: {
  children: ReactNode
  params: Promise<{ hostId: string; uuid: string }>
}) {
  return (
    <WorkflowStepToolsProvider>
      <VirtualMachineFrameEntry params={params}>{children}</VirtualMachineFrameEntry>
    </WorkflowStepToolsProvider>
  )
}
