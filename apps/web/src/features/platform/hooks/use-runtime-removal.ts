'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { type ActionResult, unwrapActionResult } from '@/shared/actions/action-result'
import { successfulBulkIds } from '@/shared/actions/bulk-action-results'
import { reportBulkResults, runBulkItems } from '@/shared/ui/data-grid/run-bulk-action'
import type { BulkItemResult } from '@/shared/actions/bulk-action-results'

export const useRuntimeRemoval = <T extends { id: string }>({
  resource,
  remove,
  deselectItems,
  refresh
}: {
  resource: 'image' | 'network' | 'volume'
  remove: (ids: string[]) => Promise<ActionResult<ActionResult<unknown>[]>>
  deselectItems: (ids: ReadonlySet<string>) => void
  refresh: () => void
}) => {
  const t = useTranslations('platform')
  const failureText = useFailureText()
  const [pendingRemove, setPendingRemove] = useState<T[] | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  /** One item has its own titles and full failure details. A failure leaves the confirmation open. */
  const reportSingleRemoval = (result: BulkItemResult<unknown>) => {
    try {
      if ('status' in result) throw result.reason
      unwrapActionResult(result)
      toast({ title: t(`remove.${resource}.done`), variant: 'success' })
      return true
    } catch (error) {
      toast({ title: t(`remove.${resource}.failed`), ...failureText.toastFields(error), variant: 'danger' })
      return false
    }
  }

  const confirmRemoval = async () => {
    if (busyId || !pendingRemove?.length) return

    setBusyId(pendingRemove.length === 1 ? pendingRemove[0].id : 'bulk')
    try {
      const results = await runBulkItems(pendingRemove, items => remove(items.map(item => item.id)))
      const removedIds = successfulBulkIds(pendingRemove, results)
      deselectItems(removedIds)
      // A removal refreshes the page itself. A failed request may have removed items without saying so.
      if (removedIds.size < pendingRemove.length) refresh()
      if (pendingRemove.length === 1) {
        if (reportSingleRemoval(results[0])) setPendingRemove(null)
        return
      }
      reportBulkResults(failureText, pendingRemove, results, {
        successTitle: t(`remove.${resource}.bulkDone`),
        failureTitle: t(`remove.${resource}.bulkFailed`)
      })
      setPendingRemove(null)
    } finally {
      setBusyId(null)
    }
  }

  return { pendingRemove, setPendingRemove, busyId, confirmRemoval }
}
