import { ActionResultError } from '@/shared/actions/action-result'

function errorMessage(error: unknown) {
  if (typeof error === 'string') return error.trim()
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string') {
    return error.message.trim()
  }
  return ''
}

function displayMessage(message: string, fallback: string) {
  const lower = message.toLowerCase()
  if (
    !message ||
    lower.includes('an error occurred in the server components render') ||
    lower.includes('specific message is omitted in production builds') ||
    lower.includes('digest property is included')
  )
    return fallback
  if (
    ['failed to fetch', 'load failed', 'networkerror when attempting to fetch resource.'].includes(lower) ||
    lower.includes('fetch failed')
  )
    return 'Could not reach the server.'
  return message
}

const defaultFailureMessage = 'The server did not return details for this failure.'

/** The user-facing message for a failure, without its support reference. */
function getFailureMessage(error: unknown, fallback = defaultFailureMessage): string {
  return displayMessage(errorMessage(error), fallback)
}

/** The request ID a user can pass to an administrator, when the server issued one. */
function getFailureReference(error: unknown): string | undefined {
  const requestId = error instanceof ActionResultError ? error.failure.requestId : undefined
  return requestId && requestId !== 'local' ? requestId : undefined
}

/** A one-line message for inline text, with the support reference appended. */
export function getDisplayErrorMessage(error: unknown, fallback = defaultFailureMessage): string {
  const message = getFailureMessage(error, fallback)
  const requestId = getFailureReference(error)
  return requestId ? `${message} Reference: ${requestId}` : message
}

/** Message, error code and support reference for a failure toast; the toast shows the last two in its details. */
export const failureToastFields = (error: unknown, fallback?: string) => ({
  description: getFailureMessage(error, fallback),
  requestId: getFailureReference(error),
  errorCode: error instanceof ActionResultError ? error.failure.code : undefined
})
