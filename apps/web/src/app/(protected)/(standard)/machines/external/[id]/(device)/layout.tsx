import type { ReactNode } from 'react'
import { ExternalDeviceFrameEntry } from '@/features/applications/pages/external-devices/device-detail'
import { WorkflowStepToolsProvider } from '@/features/automations/step-trial/workflow-step-tools-provider'

/** Keeps the viewer and its data while the sections below change. */
export default async function ExternalDeviceLayout({
  children,
  params
}: {
  children: ReactNode
  params: Promise<{ id: string }>
}) {
  return (
    <WorkflowStepToolsProvider>
      <ExternalDeviceFrameEntry id={(await params).id}>{children}</ExternalDeviceFrameEntry>
    </WorkflowStepToolsProvider>
  )
}
