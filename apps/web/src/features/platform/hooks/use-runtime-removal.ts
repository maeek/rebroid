'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { type ActionResult, unwrapActionResult } from '@/shared/actions/action-result'
import { successfulBulkIds } from '@/shared/actions/bulk-action-results'
import { dockerRowId } from '@/shared/model/platform/docker-host'
import { needsRefreshAfterBulk, reportBulkResults, runBulkItems } from '@/shared/ui/data-grid/run-bulk-action'
import type { BulkItemResult } from '@/shared/actions/bulk-action-results'
import type { DockerResourceRef } from '@/shared/contracts/platform'

/** Removes Docker resources, each on its own host, after a confirmation. */
export const useRuntimeRemoval = <T extends DockerResourceRef>({
  resource,
  remove,
  deselectItems,
  refresh
}: {
  resource: 'image' | 'network' | 'volume'
  remove: (items: DockerResourceRef[]) => Promise<ActionResult<ActionResult<unknown>[]>>
  /** Takes the row ids that `dockerRowId` makes. */
  deselectItems: (rowIds: ReadonlySet<string>) => void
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

    setBusyId(pendingRemove.length === 1 ? dockerRowId(pendingRemove[0]) : 'bulk')
    try {
      const results = await runBulkItems(pendingRemove, items =>
        remove(items.map(({ hostId, id }) => ({ hostId, id })))
      )
      const rows = pendingRemove.map(item => ({ id: dockerRowId(item) }))
      deselectItems(successfulBulkIds(rows, results))
      if (needsRefreshAfterBulk(results)) refresh()
      if (pendingRemove.length === 1) {
        if (reportSingleRemoval(results[0])) setPendingRemove(null)
        return
      }
      reportBulkResults(failureText, rows, results, {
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
