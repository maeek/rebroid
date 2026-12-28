import { AutomationsListPage } from '../../automations-page/list/automations-list-page'
import { AutomationPageUnavailable } from '../../automations-page/shared/automation-page-unavailable'
import { loadAutomationsListPageData } from './page-data.server'
import type { WorkflowGridSearchParams } from '@/shared/model/workflow-grid-query'

export const AutomationsListPageEntry = async ({
  searchParams
}: {
  searchParams?: Promise<WorkflowGridSearchParams>
}) => {
  const result = await loadAutomationsListPageData((await searchParams) ?? {})
  if (!result.ok)
    return (
      <AutomationPageUnavailable
        page='/automations/workflows'
        requestId={result.requestId}
      />
    )
  const { machines, automationsPage, gridQuery, machineTypes, workflowHistoryRetention } = result.data

  return (
    <AutomationsListPage
      canRun={result.data.canRun}
      machines={machines}
      automationsPage={automationsPage}
      gridQuery={gridQuery}
      machineTypes={machineTypes}
      workflowHistoryRetention={workflowHistoryRetention}
    />
  )
}
