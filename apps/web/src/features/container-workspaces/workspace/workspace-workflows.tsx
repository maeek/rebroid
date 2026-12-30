'use client'

import { runOnMachineAction } from '@/server/orchestrator/automations/automation-run-actions'
import { containerWorkspaceRunsPath } from '@/shared/model/workflows/machine-runs-path'
import { MachineWorkflowsSection } from '@/shared/ui/automation/machine-runs/machine-workflows-section'
import { OtherOwnerNotice } from '@/shared/ui/automation/machine-runs/other-owner-notice'
import { RunMachineWorkflow } from '@/shared/ui/automation/machine-runs/run-machine-workflow'

/** What the account may do on a container's Workflows tab, besides running workflows. */
export type WorkspaceWorkflowAccess = { mine: boolean; canViewFullTrace: boolean; canTrySteps: boolean }

/** The Workflows tab of a container. A workflow runs only on containers of its owner. */
export const WorkspaceWorkflows = ({
  workspaceId,
  access: { mine, canViewFullTrace, canTrySteps }
}: {
  workspaceId: string
  access: WorkspaceWorkflowAccess
}) => {
  if (!mine) return <OtherOwnerNotice />
  const target = { kind: 'container-workspace', id: workspaceId } as const
  return (
    <MachineWorkflowsSection
      endpoint={containerWorkspaceRunsPath(workspaceId)}
      canViewFullTrace={canViewFullTrace}
      stepTarget={canTrySteps ? target : undefined}
      launch={launch => (
        <RunMachineWorkflow
          {...launch}
          runOnMachine={runOnMachineAction}
          machine={target}
        />
      )}
    />
  )
}
