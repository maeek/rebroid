import { unstable_rethrow } from 'next/navigation'
import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { logger } from '@/server/observability/logger'
import { getRequestId } from '@/server/observability/request-id'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import {
  actionError,
  actionOk,
  type ActionError,
  type ActionResult,
  type OperationErrorCode
} from '@/shared/actions/action-result'
import { orchestratorErrorMessage, orchestratorErrorMessageKey } from '@/shared/model/failures/orchestrator-error'

const defaultActionFailureMessage = 'The action failed. Try again or check the server logs.'
const unreachableOrchestratorMessage = 'Could not reach the orchestrator. Check the runtime service and try again.'

const asErrorRecord = (error: unknown): Record<string, unknown> | null =>
  typeof error === 'object' && error !== null ? (error as Record<string, unknown>) : null

const errorStatus = (error: unknown) => {
  if (error instanceof OrchestratorRequestError) return error.status
  if (error instanceof PublicActionError) return error.status
  const record = asErrorRecord(error)
  return typeof record?.status === 'number' ? record.status : undefined
}

/** The orchestrator never produced an answer, as opposed to answering with an error. */
const isUnreachable = (error: OrchestratorRequestError) =>
  Boolean(error.details?.transport) || (!error.details?.code && [502, 503, 504].includes(error.status))

const operationErrorCode = (error: unknown): OperationErrorCode => {
  if (error instanceof PublicActionError) return error.code
  const status = errorStatus(error)
  // A 401 from the orchestrator rejects the web service's shared secret, not the user's session.
  if (error instanceof OrchestratorRequestError && status === 401) return 'upstream_error'
  if (status === 400 || status === 422) return 'validation'
  if (status === 401) return 'unauthenticated'
  if (status === 403) return 'forbidden'
  if (status === 404) return 'not_found'
  if (status === 409) return 'conflict'
  if (status === 429) return 'rate_limited'
  if (error instanceof OrchestratorRequestError) {
    return status === 502 || status === 503 || status === 504 ? 'upstream_unavailable' : 'upstream_error'
  }
  return 'internal'
}

type SafeMessage = Pick<ActionError, 'message' | 'messageKey' | 'messageValues'>

const fallback = (fallbackMessage: string): SafeMessage =>
  fallbackMessage === defaultActionFailureMessage
    ? { message: fallbackMessage, messageKey: 'errors.action.failed' }
    : { message: fallbackMessage }

/** The English message, plus the key of its translation when the web app wrote it. Orchestrator text has none. */
const safeMessageForActionError = (error: unknown, fallbackMessage: string): SafeMessage => {
  if (error instanceof PublicActionError) {
    return {
      message: error.message,
      ...(error.messageKey && { messageKey: error.messageKey }),
      ...(error.messageValues && { messageValues: error.messageValues })
    }
  }
  if (error instanceof OrchestratorRequestError) {
    if (isUnreachable(error))
      return { message: unreachableOrchestratorMessage, messageKey: 'errors.action.orchestratorUnreachable' }
    const message = orchestratorErrorMessage(error.details?.code, error.message)
    if (message === null) return fallback(fallbackMessage)
    // The one refusal with numbers of its own that has a translation.
    if (error.details?.disk) return { message, messageKey: 'errors.limits.hostDisk', messageValues: error.details.disk }
    const messageKey = orchestratorErrorMessageKey(error.details?.code)
    return messageKey ? { message, messageKey } : { message }
  }
  return fallback(fallbackMessage)
}

export const toActionError = (
  error: unknown,
  requestId: string,
  fallbackMessage = defaultActionFailureMessage
): ActionError => {
  const status = errorStatus(error)
  return {
    ...safeMessageForActionError(error, fallbackMessage),
    code: operationErrorCode(error),
    requestId,
    ...(status ? { status } : {}),
    ...(error instanceof OrchestratorRequestError &&
      error.details?.retryable !== undefined && { retryable: error.details.retryable }),
    ...(error instanceof OrchestratorRequestError && error.details?.devices && { devices: error.details.devices }),
    ...(error instanceof PublicActionError && error.fieldErrors ? { fieldErrors: error.fieldErrors } : {})
  }
}

export const runSafeAction = async <T>(
  operation: (requestId: string) => Promise<T> | T,
  {
    fallbackMessage = defaultActionFailureMessage,
    logLabel = 'Server action failed'
  }: {
    fallbackMessage?: string
    logLabel?: string
  } = {}
): Promise<ActionResult<T>> => {
  const requestId = await getRequestId()
  try {
    return actionOk(await operation(requestId), requestId)
  } catch (error) {
    unstable_rethrow(error)
    const safeError = toActionError(error, requestId, fallbackMessage)
    logger.error('server_action.failed', {
      requestId,
      label: logLabel,
      errorName: error instanceof Error ? error.name : 'UnknownError',
      errorCode: safeError.code,
      errorStatus: safeError.status
    })
    return actionError(safeError, requestId)
  }
}
