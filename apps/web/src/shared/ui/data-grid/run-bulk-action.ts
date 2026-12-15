import { toast } from '@/hooks/use-toast'
import { successfulBulkIds, summarizeBulkResults } from '@/shared/actions/bulk-action-results'
import type { FailureText } from '@/hooks/use-failure-text'

type BulkResult = Parameters<typeof summarizeBulkResults>[1][number]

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

/** Runs `perform` for every item in parallel, reports the outcome in one toast and returns the settled results. */
export const runBulkAction = async <TItem extends { id: string }, TValue>(
  failureText: FailureText,
  items: readonly TItem[],
  perform: (item: TItem) => Promise<TValue>,
  titles: BulkActionTitles
) => {
  const results = await Promise.allSettled(items.map(perform))
  return { results, succeededIds: reportBulkResults(failureText, items, results, titles) }
}
