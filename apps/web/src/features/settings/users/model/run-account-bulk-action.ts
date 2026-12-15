import { reportBulkResults } from '@/shared/ui/data-grid/run-bulk-action'
import type { FailureText } from '@/hooks/use-failure-text'
import type { ActionResult } from '@/shared/actions/action-result'

type BulkTitles = Parameters<typeof reportBulkResults>[3]
type ItemResult<Value> = ActionResult<Value> | PromiseRejectedResult

/**
 * Sends every selected id in one Server Action, which applies them in one account write, then reports each item's
 * outcome. A failure of the whole request counts against every item.
 */
export const runAccountBulkAction = async <Item extends { id: string }, Value>(
  failureText: FailureText,
  items: readonly Item[],
  perform: (ids: string[]) => Promise<ActionResult<ActionResult<Value>[]>>,
  titles: BulkTitles
) => {
  let results: ItemResult<Value>[]
  try {
    const outcome = await perform(items.map(item => item.id))
    results = outcome.ok ? outcome.data : items.map(() => outcome)
  } catch (error) {
    results = items.map((): PromiseRejectedResult => ({ status: 'rejected', reason: error }))
  }
  const values = new Map<string, Value>()
  results.forEach((result, index) => {
    if ('ok' in result && result.ok) values.set(items[index].id, result.data)
  })
  return { values, succeededIds: reportBulkResults(failureText, items, results, titles) }
}
