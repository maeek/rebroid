import { notFound } from 'next/navigation'
import { isWorkflowRun, workflowCatalogIsDisabled } from '@/server/orchestrator/automations/active-workflow-runs-query'
import { orchestratorAutomationsClient } from '@/server/orchestrator/automations/client'
import { listWorkflowDeviceNames } from '@/server/orchestrator/automations/workflow-device-options'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { hasPermission } from '@/shared/permissions/permissions'
import type { WorkflowRunHistoryQuery } from '@/shared/contracts/automation'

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
    if (workflowCatalogIsDisabled(error)) {
      catalogDisabled = true
      return null
    }
    throw error
  })
  if (
    !automation &&
    (!catalogDisabled || selectedRunId === undefined || !hasPermission(user.permissions, 'automations:run'))
  )
    notFound()

  const loadSelectedRun = async () => {
    if (selectedRunId === undefined) return undefined
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(selectedRunId)) {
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
  const [applications, selectedRun] = await Promise.all([listWorkflowDeviceNames(user), loadSelectedRun()])

  const search = query.q?.toLowerCase()
  const matchingTargetIds = search
    ? applications.filter(device => device.name.toLowerCase().includes(search)).map(device => device.id)
    : []
  const page =
    selectedRunId === undefined
      ? await orchestratorAutomationsClient.searchRunHistory(user.ownerUserId, id, query, matchingTargetIds)
      : undefined

  return {
    applications,
    canRun: hasPermission(user.permissions, 'automations:run'),
    automation: automation && { id: automation.id, name: automation.name },
    runs: page?.items ?? [],
    total: page?.total ?? 0,
    gridQuery: { ...query, page: page?.page ?? 1, pageSize: page?.pageSize ?? 50 },
    selectedRun
  }
}
