import 'server-only'
import type { MessageKey, MessageValues } from '@/i18n/message-key'
import type { OperationErrorCode } from '@/shared/actions/action-result'

interface PublicActionErrorOptions {
  code: OperationErrorCode
  status?: number
  fieldErrors?: Record<string, string[]>
  /** The translation of `message` for the client. The English `message` stays for logs and the public API. */
  messageKey?: MessageKey
  messageValues?: MessageValues
  /** The request never had an effect, so that it can be sent again. */
  retryable?: boolean
}

export class PublicActionError extends Error {
  readonly code: OperationErrorCode
  readonly status?: number
  readonly fieldErrors?: Record<string, string[]>
  readonly messageKey?: MessageKey
  readonly messageValues?: MessageValues
  readonly retryable?: boolean

  constructor(
    message: string,
    { code, status, fieldErrors, messageKey, messageValues, retryable }: PublicActionErrorOptions
  ) {
    super(message)
    this.name = 'PublicActionError'
    this.code = code
    this.status = status
    this.fieldErrors = fieldErrors
    this.messageKey = messageKey
    this.messageValues = messageValues
    this.retryable = retryable
  }
}
