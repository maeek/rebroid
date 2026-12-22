import { notFound } from 'next/navigation'
import { isWorkflowRun } from '@/server/orchestrator/automations/active-workflow-runs-query'
import { orchestratorAutomationsClient } from '@/server/orchestrator/automations/client'
import { searchWorkflowRunHistory } from '@/server/orchestrator/automations/run-history-search'
import { webhookClient } from '@/server/orchestrator/automations/webhook-client'
import { listWorkflowMachines } from '@/server/orchestrator/automations/workflow-device-options'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { isFeatureOffError, OrchestratorRequestError } from '@/server/orchestrator/request'
import { runSelectorPattern } from '@/shared/model/input-limits'
import { pagePath, withHash } from '@/shared/navigation/path'
import { hasPermission } from '@/shared/permissions/permissions'
import type { WorkflowRunHistoryQuery } from '@/shared/contracts/automation'
import type { Route } from 'next'

export const loadAutomationTracesPageData = async (
  id: string,
  selectedRunId?: string,
  query: WorkflowRunHistoryQuery = {}
) => {
  const user = await getCurrentUserContext()
  if (!hasPermission(user.permissions, 'automations:manage')) notFound()
  let catalogDisabled = false
  const automation = await orchestratorAutomationsClient.get(user.ownerUserId, id).catch(error => {
    if (error instanceof OrchestratorRequestError && error.status === 404) return null
    if (isFeatureOffError(error)) {
      catalogDisabled = true
      return null
    }
    throw error
  })
  if (
    !automation &&
    (selectedRunId === undefined || (catalogDisabled && !hasPermission(user.permissions, 'automations:run')))
  )
    notFound()

  const loadSelectedRun = async () => {
    if (selectedRunId === undefined) return undefined
    if (!runSelectorPattern.test(selectedRunId)) {
      if (!automation) notFound()
      return undefined
    }
    const selected = await orchestratorAutomationsClient.getRun(user.ownerUserId, selectedRunId).catch(error => {
      if (error instanceof OrchestratorRequestError && error.status === 404) return null
      throw error
    })
    if (selected?.automationId === id && isWorkflowRun(selected)) return selected
    if (!automation) notFound()
    return undefined
  }
  const [applications, selectedRun] = await Promise.all([listWorkflowMachines(user), loadSelectedRun()])

  const page = selectedRunId === undefined ? await searchWorkflowRunHistory(user, id, query, applications) : undefined

  const deliveries =
    automation && selectedRunId === undefined
      ? await webhookClient.workflowDeliveries(user.ownerUserId, id).catch(() => null)
      : []
  let source: { name: string; href: Route } | undefined
  if (automation && selectedRun?.automationTriggerId && selectedRun.trigger === 'schedule') {
    const schedule = await orchestratorAutomationsClient
      .getTrigger(user.ownerUserId, selectedRun.automationTriggerId)
      .catch(error => {
        if (error instanceof OrchestratorRequestError && error.status === 404) return null
        throw error
      })
    if (schedule?.automationId === id)
      source = {
        name: schedule.name,
        href: withHash(pagePath('/automations/workflows/[id]', { id }), `schedule-${schedule.id}`)
      }
  }
  if (automation && selectedRun?.trigger === 'webhook' && selectedRun.webhookEndpointId) {
    const endpoint = await webhookClient.get(user.ownerUserId, selectedRun.webhookEndpointId).catch(error => {
      if (error instanceof OrchestratorRequestError && error.status === 404) return null
      throw error
    })
    if (endpoint) source = { name: endpoint.name, href: pagePath('/automations/webhooks/[id]', { id: endpoint.id }) }
  }
  return {
    deliveries,
    catalogDisabled,
    source,
    applications,
    canRun: hasPermission(user.permissions, 'automations:run'),
    automation: automation && { id: automation.id, name: automation.name, runsOn: automation.runsOn },
    runs: page?.items ?? [],
    total: page?.total ?? 0,
    // Later pages are read by workflow id, which needs the workflow itself.
    nextCursor: automation ? (page?.nextCursor ?? null) : null,
    gridQuery: { ...query, page: page?.page ?? 1, pageSize: page?.pageSize ?? 50 },
    selectedRun
  }
}
