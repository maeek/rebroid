import { Suspense } from 'react'
import { runSafeAction } from '@/server/actions/safe-action'
import { requireAutomationUser } from '@/server/orchestrator/automations/action-helpers'
import { WorkflowTypeChooser } from '../../automations-page/editor/workflow-type-chooser'
import { AutomationPageUnavailable } from '../../automations-page/shared/automation-page-unavailable'
import type { AvailableMachineType } from '@/shared/model/workflows/workflow-machine'

type TypeEntryProps = { types: readonly AvailableMachineType[] }

async function WorkflowTypes({ types }: TypeEntryProps) {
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

export const NewWorkflowTypeEntry = ({ types }: TypeEntryProps) => (
  <Suspense
    fallback={
      <WorkflowTypeChooser
        types={types}
        loading
      />
    }
  >
    <WorkflowTypes types={types} />
  </Suspense>
)
