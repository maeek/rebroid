'use server'

import { recordApplicationAudit } from '@/server/audit/application-event'
import { orchestratorAppRuntimeClient } from '../../runtime-client'
import {
  requireApplicationPermissions,
  assertCanUseOwnedApplicationRuntime,
  requireOwnedRuntimeContext,
  ownedRuntimeMessage
} from '../common/action-helpers'

export const getApplicationClipboardAction = async (id: string) => {
  await requireOwnedRuntimeContext(
    id,
    ownedRuntimeMessage,
    requireApplicationPermissions('You do not have permission to sync clipboard.', 'applications:sync-clipboard')
  )
  return orchestratorAppRuntimeClient.getClipboard(id)
}

export const setApplicationClipboardAction = async (id: string, text: string) => {
  const { app, user } = await assertCanUseOwnedApplicationRuntime(
    id,
    ownedRuntimeMessage,
    requireApplicationPermissions('You do not have permission to sync clipboard.', 'applications:sync-clipboard')
  )
  const result = await orchestratorAppRuntimeClient.setClipboard(id, text)
  recordApplicationAudit(
    user.ownerUserId,
    'application.clipboard.write',
    { id, name: app.name },
    { length: text.length }
  )
  return result
}
