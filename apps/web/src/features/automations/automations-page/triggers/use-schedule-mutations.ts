'use client'

import { useRef, useState, type RefObject } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { useImmediateSave } from '@/hooks/use-immediate-save'
import { toast } from '@/hooks/use-toast'
import { useValueChange } from '@/hooks/use-value-change'
import {
  deleteAutomationTriggerAction,
  deleteAutomationTriggersAction,
  runAutomationTriggerAction,
  runAutomationTriggersAction,
  setAutomationTriggersEnabledAction,
  updateAutomationTriggerAction
} from '@/server/orchestrator/automations/automation-trigger-actions'
import { type ActionResult, unwrapActionResult } from '@/shared/actions/action-result'
import { runBulkAction } from '@/shared/ui/data-grid/run-bulk-action'
import type { AutomationRun, AutomationTrigger } from '@/shared/contracts/automation'

/** Drops run receipts once the listed schedule shows that run or a newer one. */
export function pruneObservedTriggerRuns(
  current: ReadonlyMap<string, AutomationRun | null>,
  triggers: readonly AutomationTrigger[]
) {
  const observed = triggers.filter(trigger => {
    const receipt = current.get(trigger.id)
    return receipt && (trigger.lastRunId === receipt.id || (trigger.lastRunAt ?? '') > receipt.createdAt)
  })
  if (observed.length === 0) return current
  const next = new Map(current)
  for (const trigger of observed) next.delete(trigger.id)
  return next
}

type BulkSchedulePending = 'enable' | 'disable' | 'run' | 'delete'

/** Row and bulk schedule actions: enable/disable, run now and delete. */
export function useScheduleMutations({
  triggers,
  selectedTriggers,
  deselectItems,
  mutationPendingRef
}: {
  triggers: readonly AutomationTrigger[]
  selectedTriggers: readonly AutomationTrigger[]
  deselectItems: (ids: ReadonlySet<string>) => void
  /** Shared with the schedule editor so only one schedule mutation runs at a time. */
  mutationPendingRef: RefObject<boolean>
}) {
  const t = useTranslations('automationTriggers.mutations')
  const failureText = useFailureText()
  const router = useRouter()
  const toggleFeedback = useImmediateSave()
  const [busyId, setBusyId] = useState<string | null>(null)
  const [bulkPending, setBulkPending] = useState<BulkSchedulePending | null>(null)
  const [triggerRuns, setTriggerRuns] = useState<ReadonlyMap<string, AutomationRun | null>>(() => new Map())
  const [pendingDelete, setPendingDelete] = useState<AutomationTrigger | null>(null)
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false)
  const enqueuingTriggers = useRef(new Set<string>())
  useValueChange([triggers], () => setTriggerRuns(current => pruneObservedTriggerRuns(current, triggers)))

  const exclusive = async (id: string, run: () => Promise<void>, failureTitle: string) => {
    if (mutationPendingRef.current) return
    mutationPendingRef.current = true
    setBusyId(id)
    try {
      await run()
    } catch (error) {
      toast({ title: failureTitle, ...failureText.toastFields(error), variant: 'danger' })
    } finally {
      mutationPendingRef.current = false
      setBusyId(null)
    }
  }

  const toggleEnabled = (trigger: AutomationTrigger, enabled: boolean) =>
    exclusive(
      trigger.id,
      () =>
        toggleFeedback.save(trigger.id, async () => {
          unwrapActionResult(await updateAutomationTriggerAction(trigger.id, { enabled }))
          router.refresh()
        }),
      t('updateFailed')
    )

  const remove = (trigger: AutomationTrigger) =>
    exclusive(
      trigger.id,
      async () => {
        unwrapActionResult(await deleteAutomationTriggerAction(trigger.id))
        deselectItems(new Set([trigger.id]))
        setPendingDelete(null)
        router.refresh()
        toast({ title: t('deleted'), variant: 'success' })
      },
      t('deleteFailed')
    )

  const runNow = async (trigger: AutomationTrigger) => {
    if (mutationPendingRef.current || enqueuingTriggers.current.has(trigger.id)) return
    const previousRun = triggerRuns.get(trigger.id)
    enqueuingTriggers.current.add(trigger.id)
    setTriggerRuns(current => new Map(current).set(trigger.id, null))
    try {
      const run = unwrapActionResult(await runAutomationTriggerAction(trigger.id))
      setTriggerRuns(current => new Map(current).set(trigger.id, run))
      router.refresh()
    } catch (error) {
      setTriggerRuns(current => {
        const next = new Map(current)
        if (previousRun) next.set(trigger.id, previousRun)
        else next.delete(trigger.id)
        return next
      })
      toast({
        title: t('runFailed'),
        ...failureText.toastFields(error),
        variant: 'danger'
      })
    } finally {
      enqueuingTriggers.current.delete(trigger.id)
    }
  }

  /** Returns what the server answered for each schedule that succeeded. */
  const bulk = async <T>(
    pending: BulkSchedulePending,
    action: (ids: string[]) => Promise<ActionResult<ActionResult<T>[]>>,
    titles: { successTitle: string; failureTitle: string },
    targets: readonly AutomationTrigger[] = selectedTriggers
  ) => {
    if (mutationPendingRef.current || targets.length === 0) return
    mutationPendingRef.current = true
    setBulkPending(pending)
    try {
      const { succeededIds, values } = await runBulkAction(
        failureText,
        targets,
        items => action(items.map(trigger => trigger.id)),
        titles
      )
      deselectItems(succeededIds)
      if (pending === 'delete') setBulkDeleteOpen(false)
      // A change refreshes the page itself. A failed request may have changed schedules without saying so.
      if (succeededIds.size < targets.length) router.refresh()
      return values
    } finally {
      mutationPendingRef.current = false
      setBulkPending(null)
    }
  }

  const updateSelectedEnabled = async (enabled: boolean) => {
    await bulk(enabled ? 'enable' : 'disable', ids => setAutomationTriggersEnabledAction(ids, enabled), {
      successTitle: enabled ? t('bulkEnabled') : t('bulkDisabled'),
      failureTitle: t('bulkUpdateFailed')
    })
  }

  /**
   * Starts one run of each selected schedule now, with one summary for all. A schedule whose own Run now is still
   * starting is left out, so it is not queued twice.
   */
  const runSelected = async () => {
    const runs = await bulk(
      'run',
      runAutomationTriggersAction,
      { successTitle: t('bulkStarted'), failureTitle: t('bulkStartFailed') },
      selectedTriggers.filter(trigger => !enqueuingTriggers.current.has(trigger.id))
    )
    if (runs?.size) setTriggerRuns(current => new Map([...current, ...runs]))
  }

  const deleteSelected = () =>
    bulk('delete', deleteAutomationTriggersAction, {
      successTitle: t('bulkDeleted'),
      failureTitle: t('bulkDeleteFailed')
    })

  return {
    toggleFeedback,
    busyId,
    bulkPending,
    triggerRuns,
    pendingDelete,
    setPendingDelete,
    bulkDeleteOpen,
    setBulkDeleteOpen,
    toggleEnabled,
    remove,
    runNow,
    runSelected,
    updateSelectedEnabled,
    deleteSelected
  }
}
