'use client'

import { AppAutomationRunAction } from '@/features/applications/viewer/actions/app-automation-run-action'
import { deviceWorkflowRunsPath } from '@/shared/model/workflows/machine-runs-path'
import { MachineWorkflowsSection } from '@/shared/ui/automation/machine-runs/machine-workflows-section'

/** The Workflows tab of a managed device, whose runs start with a profile and start options. */
export const AppWorkflowsSection = ({
  appId,
  canViewFullTrace,
  canTrySteps,
  running
}: {
  appId: string
  canViewFullTrace: boolean
  canTrySteps: boolean
  running: boolean
}) => (
  <MachineWorkflowsSection
    endpoint={deviceWorkflowRunsPath(appId)}
    canViewFullTrace={canViewFullTrace}
    stepTarget={canTrySteps ? { deviceId: appId, external: false, ready: running } : undefined}
    launch={launch => <AppAutomationRunAction {...launch} />}
  />
)
