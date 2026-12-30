import { asDynamicTranslator } from '@/i18n/dynamic-translator'
import { namedFailureValues } from '@/i18n/named-failure-values'
import { ActionResultError, type OperationErrorCode } from '@/shared/actions/action-result'
import type { MessageKey } from '@/i18n/message-key'
import type { useTranslations } from 'next-intl'

/** The root translator from `useTranslations()` or `getTranslations()`. */
export type ErrorTranslator = ReturnType<typeof useTranslations<never>>

/**
 * What a failure tells the user. `title` is the translated kind of failure and is present when the failure has an
 * error code or never reached the server. `detail` is the server's message as received, or its translation when the
 * web app wrote it.
 */
export interface FailureSummary {
  title?: string
  detail?: string
  requestId?: string
  code?: OperationErrorCode
}

function errorMessage(error: unknown) {
  if (typeof error === 'string') return error.trim()
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string') {
    return error.message.trim()
  }
  return ''
}

const isHiddenServerMessage = (lower: string) =>
  lower.includes('an error occurred in the server components render') ||
  lower.includes('specific message is omitted in production builds') ||
  lower.includes('digest property is included')

const isUnreachable = (lower: string) =>
  ['failed to fetch', 'load failed', 'networkerror when attempting to fetch resource.'].includes(lower) ||
  lower.includes('fetch failed')

/** The request ID a user can pass to an administrator, when the server issued one. */
function getFailureReference(error: unknown): string | undefined {
  const requestId = error instanceof ActionResultError ? error.failure.requestId : undefined
  return requestId && requestId !== 'local' ? requestId : undefined
}

/** The translation of a web-authored message, or null when this build has no such key. */
const translatedMessage = (t: ErrorTranslator, error: unknown) => {
  if (!(error instanceof ActionResultError) || !error.failure.messageKey) return null
  const key: MessageKey = error.failure.messageKey
  const { messageValues } = error.failure
  return t.has(key) ? asDynamicTranslator(t)(key, messageValues && namedFailureValues(t, messageValues)) : null
}

/** The translated kind of failure, the message below it, the error code and the support reference. */
export function describeFailure(t: ErrorTranslator, error: unknown, fallback?: string): FailureSummary {
  const message = errorMessage(error)
  const lower = message.toLowerCase()
  const requestId = getFailureReference(error)
  const code = error instanceof ActionResultError ? error.failure.code : undefined
  if (message && isUnreachable(lower)) return { title: t('errors.unreachable'), requestId, code }

  const shownMessage = message && !isHiddenServerMessage(lower) ? message : ''
  const detail = translatedMessage(t, error) ?? (shownMessage || fallback || t('errors.noDetails'))
  const title = code ? t(`errors.${code}`) : undefined
  return { title, detail: detail === title ? undefined : detail, requestId, code }
}

/** One line for inline text: the kind of failure, the message and the support reference. */
export function getDisplayErrorMessage(t: ErrorTranslator, error: unknown, fallback?: string): string {
  const { title, detail, requestId } = describeFailure(t, error, fallback)
  return [title, detail, requestId ? t('errors.reference', { requestId }) : undefined].filter(Boolean).join(' ')
}

/**
 * The fields of a failure toast: the kind of failure as its description, the message below it, and the error code
 * and support reference for its details disclosure.
 */
export const failureToastFields = (t: ErrorTranslator, error: unknown, fallback?: string) => {
  const { title, detail, requestId, code } = describeFailure(t, error, fallback)
  return {
    description: title ?? detail,
    detail: title ? detail : undefined,
    requestId,
    errorCode: code
  }
}
