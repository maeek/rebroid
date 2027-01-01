import { runSafeAction } from '@/server/actions/safe-action'
import { requireAutomationUser } from '@/server/orchestrator/automations/action-helpers'
import { listWorkflowCommands } from '@/server/orchestrator/automations/workflow-steps'
import { WorkflowTypeChooser } from '../../automations-page/editor/workflow-type-chooser'
import { AutomationPageUnavailable } from '../../automations-page/shared/automation-page-unavailable'
import { offeredStarters } from '../../starters/offered-starters.server'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

type TypeEntryProps = { types: readonly WorkflowMachineType[] }

export async function NewWorkflowTypeEntry({ types }: TypeEntryProps) {
  const result = await runSafeAction(
    async () => {
      const user = await requireAutomationUser('automations:manage')
      return {
        starters: offeredStarters(await listWorkflowCommands(user), types),
        canChangeLimits: user.isPlatformAdmin
      }
    },
    { logLabel: 'Choose how a new workflow begins' }
  )
  if (!result.ok)
    return (
      <AutomationPageUnavailable
        page='/automations/workflows/new'
        requestId={result.requestId}
      />
    )
  return (
    <WorkflowTypeChooser
      {...result.data}
      types={types}
    />
  )
}
