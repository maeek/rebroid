import 'server-only'
import { z } from 'zod'
import { actionInt, parseActionInput } from '@/server/actions/validated-action'
import {
  ownedRuntimeMessage,
  requireApplicationPermissions,
  requireOwnedRuntimeContext
} from './actions/common/action-helpers'
import { applicationTarget } from './actions/common/action-input'
import { orchestratorAppRuntimeClient, type ApplicationLogSource } from './runtime-client'
import { sanitizeApplicationLogForUser } from './safety'

const logsInput = applicationTarget.extend({
  source: z.enum(['orchestrator', 'container', 'adb']) satisfies z.ZodType<ApplicationLogSource>,
  tail: actionInt({ min: 1, max: 1000 })
})

/** Reads an owned app's logs for a user allowed to view them, with sensitive output removed. */
export const readApplicationLogs = async (
  input: { id: string; source: ApplicationLogSource; tail: number },
  { response, signal }: { response?: 'api'; signal?: AbortSignal } = {}
) => {
  const { id, source, tail } = parseActionInput(logsInput, input)
  const user = await requireOwnedRuntimeContext(id, ownedRuntimeMessage, {
    ...requireApplicationPermissions('You do not have permission to view logs.', 'applications:view-logs'),
    response
  })
  const log = await orchestratorAppRuntimeClient.getApplicationLogs(id, source, tail, signal)
  return sanitizeApplicationLogForUser(log, user)
}
