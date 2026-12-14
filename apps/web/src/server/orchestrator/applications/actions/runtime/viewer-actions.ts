'use server'

import { viewerCommands } from '@rebroid/core/android/viewer-control'
import { z } from 'zod'
import { runSafeAction } from '@/server/actions/safe-action'
import { actionId, parseActionInput } from '@/server/actions/validated-action'
import { recordApplicationAudit } from '@/server/audit/application-event'
import { runtimeIdPattern } from '@/shared/model/input-limits'
import { getCurrentUserContext } from '../../../current-user'
import { sanitizeScrcpySessionForUser } from '../../safety'
import { orchestratorAppViewerClient } from '../../viewer-client'
import { assertViewerRevocationComplete, issueViewerGrant } from '../../viewer-grant-access'
import {
  requireApplicationPermissions,
  assertCanUseOwnedApplicationRuntime,
  requireOwnedRuntimeContext,
  ownedRuntimeControlMessage
} from '../common/action-helpers'
import { applicationTarget } from '../common/action-input'
import type { ApplicationViewerControlCommand, ViewerStreamRequest } from '@/shared/contracts/application'

const activityInput = applicationTarget.extend({ runtimeKey: z.string().regex(runtimeIdPattern) })
const controlInput = applicationTarget.extend({
  command: z.enum(viewerCommands) satisfies z.ZodType<ApplicationViewerControlCommand>
})
const surfaceInput = applicationTarget.extend({ surfaceId: actionId })
const sessionInput = applicationTarget.extend({
  prewarm: z
    // The display sidecar enforces the bitrate's range.
    .object({ bitrate: z.number().int().positive(), audio: z.boolean() })
    .strict()
    .optional() satisfies z.ZodType<ViewerStreamRequest | undefined>
})

/** `prewarm` names the stream the viewer will open, so the display starts capturing it during page load. */
export const getScrcpySessionAction = async (applicationId: string, requestedPrewarm?: ViewerStreamRequest) =>
  runSafeAction(
    async () => {
      const { id, prewarm } = parseActionInput(sessionInput, { id: applicationId, prewarm: requestedPrewarm })
      const { grant, user } = await issueViewerGrant(id, 'main', access =>
        orchestratorAppViewerClient.getScrcpySession(id, access, prewarm)
      )
      return sanitizeScrcpySessionForUser(grant, user)
    },
    { fallbackMessage: 'Could not open the live display session.', logLabel: 'Open display session' }
  )

export const recordViewerActivityAction = async (applicationId: string, requestedRuntimeKey: string) =>
  runSafeAction(
    async () => {
      const { id, runtimeKey } = parseActionInput(
        activityInput,
        { id: applicationId, runtimeKey: requestedRuntimeKey },
        { message: 'Invalid viewer runtime.' }
      )
      const user = await getCurrentUserContext()
      assertViewerRevocationComplete(user.ownerUserId)
      await orchestratorAppViewerClient.recordViewerActivity(id, user.ownerUserId, runtimeKey)
    },
    { fallbackMessage: 'Could not record viewer activity.', logLabel: 'Record viewer activity' }
  )

export const sendApplicationViewerControlAction = async (
  applicationId: string,
  requestedCommand: ApplicationViewerControlCommand
) => {
  const { id, command } = parseActionInput(controlInput, { id: applicationId, command: requestedCommand })
  const { app, user } = await assertCanUseOwnedApplicationRuntime(
    id,
    ownedRuntimeControlMessage,
    requireApplicationPermissions('You do not have permission to control this viewer.', 'applications:control-viewer')
  )
  const result = await orchestratorAppViewerClient.sendViewerControl(id, command)
  recordApplicationAudit(user.ownerUserId, 'application.viewer.control', { id, name: app.name }, { command })
  return result
}

export const createApplicationVirtualDisplayAction = async (applicationId: string) => {
  const { id } = parseActionInput(applicationTarget, { id: applicationId })
  const { grant } = await issueViewerGrant(id, 'virtual', access =>
    orchestratorAppViewerClient.createVirtualDisplay(id, access)
  )
  return grant
}

export const releaseApplicationVirtualDisplayAction = async (applicationId: string, requestedSurfaceId: string) => {
  const { id, surfaceId } = parseActionInput(surfaceInput, { id: applicationId, surfaceId: requestedSurfaceId })
  await requireOwnedRuntimeContext(
    id,
    ownedRuntimeControlMessage,
    requireApplicationPermissions(
      'You do not have permission to close displays for this viewer.',
      'applications:control-viewer'
    )
  )

  return orchestratorAppViewerClient.releaseVirtualDisplay(id, surfaceId)
}
