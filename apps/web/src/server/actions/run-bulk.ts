import 'server-only'
import { PublicActionError } from '@/server/errors/public-action-error'
import { bulkRequestLimit } from '@/shared/actions/bulk-action-results'
import { runSafeAction } from './safe-action'
import type { ActionResult } from '@/shared/actions/action-result'

/** Leaves the running items time to finish before a proxy ends the request, commonly after 60 s. */
const startBudgetMs = 20_000

// The browser sends the list, so its type is only a claim. Each single action checks its own item.
const isBulkList = (items: unknown) => Array.isArray(items) && items.length > 0 && items.length <= bulkRequestLimit

/**
 * Runs a single-item action for each item. No new item starts after 20 s; the answer then holds the results of the
 * items that ran, in request order, and the caller sends the rest again.
 */
export const runBulk = async <Item, Value>(
  items: readonly Item[],
  perform: (item: Item) => Promise<ActionResult<Value>>,
  { concurrency = 6 }: { concurrency?: number } = {}
): Promise<ActionResult<ActionResult<Value>[]>> =>
  runSafeAction(
    async () => {
      if (!isBulkList(items)) {
        throw new PublicActionError(`Select between 1 and ${bulkRequestLimit} items.`, {
          code: 'validation',
          status: 400
        })
      }
      const results: ActionResult<Value>[] = []
      const interruptions: unknown[] = []
      const startUntil = performance.now() + startBudgetMs
      let next = 0
      const work = async () => {
        while (next < items.length && !interruptions.length && (next === 0 || performance.now() < startUntil)) {
          const index = next++
          try {
            const outcome = await runSafeAction(() => perform(items[index]), { logLabel: 'Bulk item failed' })
            results[index] = outcome.ok ? outcome.data : outcome
          } catch (error) {
            // Only Next control flow gets here, such as a redirect to sign-in.
            interruptions.push(error)
          }
        }
      }
      await Promise.all(Array.from({ length: concurrency }, work))
      if (interruptions.length) throw interruptions[0]
      return results
    },
    { logLabel: 'Bulk action failed' }
  )
