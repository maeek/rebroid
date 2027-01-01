'use server'

import { z } from 'zod'
import { runBulk } from '@/server/actions/run-bulk'
import { runSafeAction } from '@/server/actions/safe-action'
import { actionId, parseActionInput } from '@/server/actions/validated-action'
import { auditActorLabel } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'
import { requireActingAdmin } from '@/server/auth/acting-admin'
import { orchestratorDiagnosticsClient } from './client'

const sessionProviderInput = z.object({ provider: z.enum(['managed', 'external']) })
const releaseSessionInput = z.object({ id: actionId, external: z.boolean() })

export const getOrchestratorHealthSummaryAction = async () => {
  await requireActingAdmin()
  return orchestratorDiagnosticsClient.healthSummary()
}

export const getDisplaySidecarHealthAction = async () => {
  await requireActingAdmin()
  return orchestratorDiagnosticsClient.displaySidecarHealth()
}

export const repairDisplaySidecarAction = async () =>
  runSafeAction(
    async () => {
      await requireActingAdmin()
      return orchestratorDiagnosticsClient.repairDisplaySidecar()
    },
    { fallbackMessage: 'Could not restart the display sidecar.', logLabel: 'Display sidecar restart' }
  )

export const listDisplaySidecarSessionsAction = async (requestedProvider: 'managed' | 'external' = 'managed') => {
  const { provider } = parseActionInput(sessionProviderInput, { provider: requestedProvider })
  await requireActingAdmin()
  return orchestratorDiagnosticsClient.listDisplaySidecarSessions(provider)
}

const releaseDisplaySidecarSession = async (sessionId: string, requestedExternal: boolean) => {
  const { id, external } = parseActionInput(releaseSessionInput, { id: sessionId, external: requestedExternal })
  const admin = await requireActingAdmin()
  const session = await (external
    ? orchestratorDiagnosticsClient.releaseDisplaySidecarSession(id, undefined, true)
    : orchestratorDiagnosticsClient.releaseDisplaySidecarSession(id))
  recordAuditEvent({
    actorUserId: admin.id,
    actorLabel: auditActorLabel(admin),
    category: 'application',
    action: 'application.viewer.end_session',
    resourceType: 'casting_session',
    resourceId: id,
    resourceLabel: session.deviceName ?? undefined,
    details: { applicationId: session.applicationId, ownerUserId: session.ownerUserId }
  })
  return session
}

export const releaseDisplaySidecarSessionsAction = async (sessions: { id: string; external: boolean }[]) =>
  runBulk(sessions, session =>
    runSafeAction(() => releaseDisplaySidecarSession(session.id, session.external), {
      fallbackMessage: 'Could not end the casting session.',
      logLabel: 'releaseDisplaySidecarSessionsAction failed'
    })
  )
