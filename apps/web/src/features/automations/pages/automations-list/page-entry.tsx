import { Suspense } from 'react'
import { AutomationsListPage } from '../../automations-page/list/automations-list-page'
import { AutomationRouteUnavailable } from '../automation-route-unavailable'
import { loadAutomationsListPageData } from './page-data.server'
import { AutomationsListPageLoading } from './page-loading'
import type { WorkflowGridSearchParams } from '@/shared/model/workflow-grid-query'

const AutomationsListPageContent = async ({ searchParams }: { searchParams?: Promise<WorkflowGridSearchParams> }) => {
  const result = await loadAutomationsListPageData((await searchParams) ?? {})
  if (!result.ok)
    return (
      <AutomationRouteUnavailable
        route='workflows'
        requestId={result.requestId}
      />
    )
  const { applications, automationsPage, gridQuery, workflowHistoryRetention } = result.data

  return (
    <AutomationsListPage
      canRun={result.data.canRun}
      initialApplications={applications}
      automationsPage={automationsPage}
      gridQuery={gridQuery}
      workflowHistoryRetention={workflowHistoryRetention}
    />
  )
}

export function AutomationsListPageEntry({ searchParams }: { searchParams?: Promise<WorkflowGridSearchParams> }) {
  return (
    <Suspense fallback={<AutomationsListPageLoading />}>
      <AutomationsListPageContent searchParams={searchParams} />
    </Suspense>
  )
}
