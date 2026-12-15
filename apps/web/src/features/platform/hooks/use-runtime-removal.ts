'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { type ActionResult, unwrapActionResult } from '@/shared/actions/action-result'
import { successfulBulkIds, summarizeBulkResults } from '@/shared/actions/bulk-action-results'

export const useRuntimeRemoval = <T extends { id: string }>({
  resource,
  remove,
  deselectItems,
  refresh
}: {
  resource: 'image' | 'network' | 'volume'
  remove: (id: string) => Promise<ActionResult<unknown>>
  deselectItems: (ids: ReadonlySet<string>) => void
  refresh: () => void
}) => {
  const t = useTranslations('platform')
  const failureText = useFailureText()
  const [pendingRemove, setPendingRemove] = useState<T[] | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  const confirmRemoval = async () => {
    if (busyId || !pendingRemove?.length) return

    setBusyId(pendingRemove.length === 1 ? pendingRemove[0].id : 'bulk')
    try {
      const results = await Promise.allSettled(pendingRemove.map(item => remove(item.id)))
      if (pendingRemove.length === 1) {
        const result = results[0]
        if (result.status === 'rejected') throw result.reason
        unwrapActionResult(result.value)
        toast({ title: t(`remove.${resource}.done`), variant: 'success' })
      } else {
        toast(
          summarizeBulkResults(
            failureText,
            results,
            t(`remove.${resource}.bulkDone`),
            t(`remove.${resource}.bulkFailed`)
          )
        )
      }
      deselectItems(successfulBulkIds(pendingRemove, results))
      setPendingRemove(null)
      refresh()
    } catch (caughtError) {
      toast({
        title: t(`remove.${resource}.failed`),
        ...failureText.toastFields(caughtError),
        variant: 'danger'
      })
    } finally {
      setBusyId(null)
    }
  }

  return { pendingRemove, setPendingRemove, busyId, confirmRemoval }
}
