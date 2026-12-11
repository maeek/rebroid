'use server'

import { z } from 'zod'
import { runSafeAction } from '@/server/actions/safe-action'
import { actionInt, parseActionInput } from '@/server/actions/validated-action'
import { orchestratorAppRuntimeClient, type ApplicationLogSource } from '../../runtime-client'
import { sanitizeApplicationLogForUser } from '../../safety'
import {
  requireApplicationPermissions,
  requireOwnedRuntimeContext,
  ownedRuntimeMessage
} from '../common/action-helpers'
import { applicationTarget } from '../common/action-input'

const logsInput = applicationTarget.extend({
  source: z.enum(['orchestrator', 'container', 'adb']) satisfies z.ZodType<ApplicationLogSource>,
  tail: actionInt({ min: 1, max: 1000 })
})

export const getApplicationLogsAction = async (
  applicationId: string,
  requestedSource: ApplicationLogSource,
  requestedTail = 300
) =>
  runSafeAction(
    async () => {
      const { id, source, tail } = parseActionInput(logsInput, {
        id: applicationId,
        source: requestedSource,
        tail: requestedTail
      })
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
        requestedSource === 'adb'
          ? 'Could not read ADB logcat. Check the managed display service and retry.'
          : 'Could not read the application logs.',
      logLabel: 'Read application logs'
    }
  )
