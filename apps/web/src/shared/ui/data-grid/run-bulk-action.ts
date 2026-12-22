import { unstable_rethrow } from 'next/navigation'
import { toast } from '@/hooks/use-toast'
import { actionError, unwrapActionResult } from '@/shared/actions/action-result'
import { bulkRequestLimit, successfulBulkIds, summarizeBulkResults } from '@/shared/actions/bulk-action-results'
import type { FailureText } from '@/hooks/use-failure-text'
import type { ActionResult } from '@/shared/actions/action-result'
import type { BulkItemResult } from '@/shared/actions/bulk-action-results'

type BulkResult = Parameters<typeof summarizeBulkResults>[1][number]
type BulkRequest<Item, Value> = (items: Item[]) => Promise<ActionResult<ActionResult<Value>[]>>
type OnBulkResult<Value> = (result: BulkItemResult<Value>, index: number) => void

interface BulkActionTitles {
  successTitle: string
  failureTitle: string
}

/** Shows the summary toast for a settled bulk action and returns the ids of the items that succeeded. */
export const reportBulkResults = (
  failureText: FailureText,
  items: readonly { id: string }[],
  results: readonly BulkResult[],
  { successTitle, failureTitle }: BulkActionTitles
) => {
  toast({ variant: 'success', ...summarizeBulkResults(failureText, results, successTitle, failureTitle) })
  return successfulBulkIds(items, results)
}

/** What an answer without results counts as. Asking again could go on forever. */
const emptyAnswer = actionError({
  message: 'The action failed. Try again or check the server logs.',
  messageKey: 'errors.action.failed'
})

/** One request's item results, or the failure that counts for every item without a result. */
const requestResults = async <Item, Value>(
  items: Item[],
  perform: BulkRequest<Item, Value>
): Promise<ActionResult<Value>[] | PromiseRejectedResult> => {
  try {
    const outcome = await perform(items)
    return unwrapActionResult(outcome.ok && !outcome.data.length ? emptyAnswer : outcome).slice(0, items.length)
  } catch (error) {
    // Next rejects the action when the server redirects, such as to sign-in, and is already leaving the page.
    unstable_rethrow(error)
    return { status: 'rejected', reason: error }
  }
}

/**
 * Sends items in as few requests as the server needs and returns one result per item, in order. A failed request
 * ends the work and counts against its items and all unsent ones. The server may still have changed them: see
 * `needsRefreshAfterBulk`.
 */
export const runBulkItems = async <Item, Value>(
  items: readonly Item[],
  perform: BulkRequest<Item, Value>,
  onResult?: OnBulkResult<Value>
): Promise<BulkItemResult<Value>[]> => {
  const results: BulkItemResult<Value>[] = []
  const settle = (result: BulkItemResult<Value>) => {
    results.push(result)
    onResult?.(result, results.length - 1)
  }
  while (results.length < items.length) {
    const answer = await requestResults(items.slice(results.length, results.length + bulkRequestLimit), perform)
    if (Array.isArray(answer)) answer.forEach(settle)
    else items.slice(results.length).forEach(() => settle(answer))
  }
  return results
}

/**
 * Whether the browser must refresh the page after a bulk action that refreshes it for each item that succeeds: when
 * none did, or when a whole request failed, which says nothing about its items.
 */
export const needsRefreshAfterBulk = (results: readonly BulkItemResult<unknown>[]) =>
  results.some(result => 'status' in result) || !results.some(result => 'ok' in result && result.ok)

/** Runs a bulk action like `runBulkItems` and reports the outcome in one toast. */
export const runBulkAction = async <Item extends { id: string }, Value>(
  failureText: FailureText,
  items: readonly Item[],
  perform: BulkRequest<Item, Value>,
  titles: BulkActionTitles,
  onResult?: OnBulkResult<Value>
) => {
  const results = await runBulkItems(items, perform, onResult)
  const values = new Map<string, Value>()
  results.forEach((result, index) => {
    if ('ok' in result && result.ok) values.set(items[index].id, result.data)
  })
  return { results, values, succeededIds: reportBulkResults(failureText, items, results, titles) }
}
