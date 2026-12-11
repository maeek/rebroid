'use server'

import { z } from 'zod'
import { runSafeAction } from '@/server/actions/safe-action'
import { actionId, parseActionInput } from '@/server/actions/validated-action'
import { requireAdmin } from '@/server/auth/authorization'
import { orchestratorDiagnosticsClient } from './client'

const sessionProviderInput = z.object({ provider: z.enum(['managed', 'external']) })
const releaseSessionInput = z.object({ id: actionId, external: z.boolean() })

export const getOrchestratorHealthSummaryAction = async () => {
  await requireAdmin()
  return orchestratorDiagnosticsClient.healthSummary()
}

export const getDisplaySidecarHealthAction = async () => {
  await requireAdmin()
  return orchestratorDiagnosticsClient.displaySidecarHealth()
}

export const repairDisplaySidecarAction = async () =>
  runSafeAction(
    async () => {
      await requireAdmin()
      return orchestratorDiagnosticsClient.repairDisplaySidecar()
    },
    { fallbackMessage: 'Could not restart the display sidecar.', logLabel: 'Display sidecar restart' }
  )

export const listDisplaySidecarSessionsAction = async (requestedProvider: 'managed' | 'external' = 'managed') => {
  const { provider } = parseActionInput(sessionProviderInput, { provider: requestedProvider })
  await requireAdmin()
  return orchestratorDiagnosticsClient.listDisplaySidecarSessions(provider)
}

export const releaseDisplaySidecarSessionAction = async (sessionId: string, requestedExternal = false) => {
  const { id, external } = parseActionInput(releaseSessionInput, { id: sessionId, external: requestedExternal })
  await requireAdmin()
  return external
    ? orchestratorDiagnosticsClient.releaseDisplaySidecarSession(id, undefined, true)
    : orchestratorDiagnosticsClient.releaseDisplaySidecarSession(id)
}
