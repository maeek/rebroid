'use server'

import { runSafeAction } from '@/server/actions/safe-action'
import { orchestratorAppRuntimeClient, type ApplicationLogSource } from '../../runtime-client'
import { sanitizeApplicationLogForUser } from '../../safety'
import {
  requireApplicationPermissions,
  requireOwnedRuntimeContext,
  ownedRuntimeMessage
} from '../common/action-helpers'

export const getApplicationLogsAction = async (id: string, source: ApplicationLogSource, tail = 300) =>
  runSafeAction(
    async () => {
      const user = await requireOwnedRuntimeContext(
        id,
        ownedRuntimeMessage,
        requireApplicationPermissions('You do not have permission to view logs.', 'applications:view-logs')
      )
      const log = await orchestratorAppRuntimeClient.getApplicationLogs(id, source, tail)
      return sanitizeApplicationLogForUser(log, user)
    },
    {
      fallbackMessage:
        source === 'adb'
          ? 'Could not read ADB logcat. Check the managed display service and retry.'
          : 'Could not read the application logs.',
      logLabel: 'Read application logs'
    }
  )
