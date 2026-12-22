import { unstable_rethrow } from 'next/navigation'
import { toast } from '@/hooks/use-toast'
import { actionError } from '@/shared/actions/action-result'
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

/** One request's item results, or the failure that counts for every item without a result. */
const requestResults = async <Item, Value>(
  items: Item[],
  perform: BulkRequest<Item, Value>
): Promise<ActionResult<Value>[] | BulkItemResult<never>> => {
  try {
    const outcome = await perform(items)
    if (!outcome.ok) return outcome
    if (outcome.data.length) return outcome.data.slice(0, items.length)
    // Asking again could go on forever.
    return actionError({
      message: 'The action failed. Try again or check the server logs.',
      messageKey: 'errors.action.failed'
    })
  } catch (error) {
    // Next rejects the action when the server redirects, such as to sign-in, and is already leaving the page.
    unstable_rethrow(error)
    return { status: 'rejected', reason: error }
  }
}

/**
 * Sends items in as few requests as the server needs and returns one result per item, in order. A failed request
 * ends the work and counts against its items and all unsent ones. The server may still have changed them, so refresh
 * the page's data unless every item succeeded.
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

/** Runs `perform` for every item as its own request. New bulk actions use `runBulkAction`. */
export const runBulkPerItem = async <TItem extends { id: string }, TValue>(
  failureText: FailureText,
  items: readonly TItem[],
  perform: (item: TItem) => Promise<TValue>,
  titles: BulkActionTitles
) => {
  const results = await Promise.allSettled(items.map(perform))
  return { results, succeededIds: reportBulkResults(failureText, items, results, titles) }
}
