import { AutomationTriggersPage } from '../../automations-page/triggers/automation-triggers-page'
import { AutomationRouteUnavailable } from '../automation-route-unavailable'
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
      <AutomationRouteUnavailable
        route='schedules'
        triggerType='schedules'
        requestId={result.requestId}
      />
    )
  const { applications, automations, gridQuery, triggersPage, targetApps, canRun, canCreateApp } = result.data

  return (
    <AutomationTriggersPage
      initialApplications={applications}
      initialAutomations={automations}
      targetApps={targetApps}
      canRun={canRun}
      canCreateApp={canCreateApp}
      triggersPage={triggersPage}
      gridQuery={gridQuery}
    />
  )
}
