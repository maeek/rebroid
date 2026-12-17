import 'server-only'
import { requireAutomationUser } from '@/server/orchestrator/automations/action-helpers'
import { orchestratorAutomationsClient } from '@/server/orchestrator/automations/client'
import { browserStreamUrl } from '@/server/orchestrator/browser-stream-url'

export const readAutomationRunEvents = async (runId: string, after: number, signal: AbortSignal) => {
  const user = await requireAutomationUser('automations:run', 'api')
  return orchestratorAutomationsClient.listRunEventPage(user.ownerUserId, runId, after, signal)
}

export const subscribeToAutomationRunEvents = async (runId: string, after: number, signal: AbortSignal) => {
  const user = await requireAutomationUser('automations:run', 'api')
  const token = await orchestratorAutomationsClient.createRunEventStreamToken(user.ownerUserId, runId, signal)
  const query = new URLSearchParams({ token: token.token, after: String(after) })
  const streamUrl = await browserStreamUrl('/automations/runs/events/ws', query)
  return { streamUrl }
}

export const cancelAutomationRun = async (runId: string) => {
  const user = await requireAutomationUser('automations:run', 'api')
  return orchestratorAutomationsClient.cancelRun(user.ownerUserId, runId)
}
