import { runSafeAction } from '@/server/actions/safe-action'
import { requireAutomationUser } from '@/server/orchestrator/automations/action-helpers'
import { WorkflowTypeChooser } from '../../automations-page/editor/workflow-type-chooser'
import { AutomationPageUnavailable } from '../../automations-page/shared/automation-page-unavailable'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

type TypeEntryProps = { types: readonly WorkflowMachineType[] }

export async function NewWorkflowTypeEntry({ types }: TypeEntryProps) {
  const result = await runSafeAction(() => requireAutomationUser('automations:manage'), {
    logLabel: 'Choose the type of a new workflow'
  })
  if (!result.ok)
    return (
      <AutomationPageUnavailable
        page='/automations/workflows/new'
        requestId={result.requestId}
      />
    )
  return <WorkflowTypeChooser types={types} />
}
