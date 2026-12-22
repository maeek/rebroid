import 'server-only'
import { requireAutomationUser } from '@/server/orchestrator/automations/action-helpers'
import { orchestratorAutomationsClient } from '@/server/orchestrator/automations/client'

export const readAutomationRunEvents = async (runId: string, after: number, signal: AbortSignal) => {
  const user = await requireAutomationUser('automations:run', 'api')
  return orchestratorAutomationsClient.listRunEventPage(user.ownerUserId, runId, after, signal)
}

export const cancelAutomationRun = async (runId: string) => {
  const user = await requireAutomationUser('automations:run', 'api')
  return orchestratorAutomationsClient.cancelRun(user.ownerUserId, runId)
}
