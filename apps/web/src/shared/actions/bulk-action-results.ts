import { ActionResultError, isActionFailure } from './action-result'
import type { ActionResult } from './action-result'
import type { FailureText } from '@/hooks/use-failure-text'

/** Most items one bulk request may name. The client sends longer lists in parts. */
export const bulkRequestLimit = 500

/** What a bulk action knows about one item. A rejection is the failure of the whole request it was sent in. */
export type BulkItemResult<Value> = ActionResult<Value> | PromiseRejectedResult

type BulkResult = PromiseSettledResult<unknown> | ActionResult<unknown>

/** The error a bulk item ended with, if it failed. */
export const bulkFailure = (result: BulkResult): { error: unknown } | undefined => {
  if ('status' in result && result.status === 'rejected') return { error: result.reason }
  const value = 'status' in result ? result.value : result
  return isActionFailure(value) ? { error: new ActionResultError(value.error) } : undefined
}

export const successfulBulkIds = (items: readonly { id: string }[], results: readonly BulkResult[]) =>
  new Set(items.filter((_, index) => results[index] && !bulkFailure(results[index])).map(item => item.id))

export const summarizeBulkResults = (
  failureText: FailureText,
  results: readonly BulkResult[],
  successTitle: string,
  failureTitle: string
): { title: string; description?: string; variant: 'success' | 'danger' } => {
  const failures = results.flatMap(result => bulkFailure(result) ?? [])
  if (!failures.length) return { title: successTitle, variant: 'success' }

  const succeeded = results.length - failures.length
  const message = failureText.message(failures[0].error)
  const count = failureText.bulkSummary(succeeded, failures.length)
  return {
    title: failureTitle,
    description: results.length > 1 ? `${count} ${message}` : message,
    variant: 'danger'
  }
}
