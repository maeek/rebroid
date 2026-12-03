'use server'

import { recordApplicationAudit } from '@/server/audit/application-event'
import { orchestratorAppRuntimeClient } from '../../runtime-client'
import {
  requireApplicationPermissions,
  assertCanUseOwnedApplicationRuntime,
  ownedRuntimeMessage
} from '../common/action-helpers'

export const captureApplicationScreenshotAction = async (id: string) => {
  const { app, user } = await assertCanUseOwnedApplicationRuntime(
    id,
    ownedRuntimeMessage,
    requireApplicationPermissions(
      'You do not have permission to capture screenshots.',
      'applications:capture-screenshot'
    )
  )
  const result = await orchestratorAppRuntimeClient.captureScreenshot(id)
  recordApplicationAudit(user.ownerUserId, 'application.screenshot.capture', { id, name: app.name })
  return result
}
