import { AutomationPageUnavailable } from '../../automations-page/shared/automation-page-unavailable'
import { AutomationTriggersPage } from '../../automations-page/triggers/automation-triggers-page'
import { loadAutomationTriggersPageData } from './page-data.server'
import type { WorkflowGridSearchParams } from '@/shared/model/workflow-grid-query'

export async function AutomationTriggersPageEntry({
  searchParams
}: {
  searchParams?: Promise<WorkflowGridSearchParams>
}) {
  const result = await loadAutomationTriggersPageData((await searchParams) ?? {})
  if (!result.ok)
    return (
      <AutomationPageUnavailable
        page='/automations/schedules'
        requestId={result.requestId}
      />
    )
  const { machines, automations, gridQuery, triggersPage, targetApps, virtualMachines, canRun, canCreateApp } =
    result.data

  return (
    <AutomationTriggersPage
      machines={machines}
      initialAutomations={automations}
      targetApps={targetApps}
      virtualMachines={virtualMachines}
      canRun={canRun}
      canCreateApp={canCreateApp}
      triggersPage={triggersPage}
      gridQuery={gridQuery}
    />
  )
}
