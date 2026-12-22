import type { ReactNode } from 'react'
import { ApplicationViewerFrameEntry } from '@/features/applications/pages/application-viewer/page-entry'
import { WorkflowStepToolsProvider } from '@/features/automations/step-trial/workflow-step-tools-provider'

/** Keeps the viewer and its data while the sections below change. */
export default async function DeviceFrameLayout({
  children,
  params
}: {
  children: ReactNode
  params: Promise<{ slug: string }>
}) {
  return (
    <WorkflowStepToolsProvider>
      <ApplicationViewerFrameEntry slug={(await params).slug}>{children}</ApplicationViewerFrameEntry>
    </WorkflowStepToolsProvider>
  )
}
