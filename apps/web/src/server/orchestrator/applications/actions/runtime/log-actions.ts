'use server'

import { orchestratorAppRuntimeClient, type ApplicationLogSource } from '../../runtime-client'
import { sanitizeApplicationLogForUser } from '../../safety'
import {
  requireApplicationPermissions,
  requireOwnedRuntimeContext,
  ownedRuntimeMessage
} from '../common/action-helpers'

export const getApplicationLogsAction = async (id: string, source: ApplicationLogSource, tail = 300) => {
  const user = await requireOwnedRuntimeContext(
    id,
    ownedRuntimeMessage,
    requireApplicationPermissions('You do not have permission to view logs.', 'applications:view-logs')
  )
  const log = await orchestratorAppRuntimeClient.getApplicationLogs(id, source, tail)
  return sanitizeApplicationLogForUser(log, user)
}
