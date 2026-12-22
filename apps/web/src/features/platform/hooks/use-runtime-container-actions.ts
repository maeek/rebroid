'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import {
  removePlatformContainerAction,
  startPlatformContainerAction,
  stopPlatformContainerAction
} from '@/server/orchestrator/platform/container-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { runBulkPerItem } from '@/shared/ui/data-grid/run-bulk-action'
import {
  canStartPlatformContainer,
  shouldStopContainerInBulkAction,
  type ContainerBulkActionType
} from '../components/runtime-containers-section-model'
import type { PlatformContainer } from '@/shared/contracts/platform'

type PendingContainerAction = { type: 'stop' | 'remove'; container: PlatformContainer } | null

interface BulkContainerAction {
  perform: (id: string) => Promise<unknown>
  eligible: (container: PlatformContainer) => boolean
}

const bulkContainerActions: Record<ContainerBulkActionType, BulkContainerAction> = {
  start: { perform: id => startPlatformContainerAction(id), eligible: canStartPlatformContainer },
  stop: { perform: id => stopPlatformContainerAction(id), eligible: shouldStopContainerInBulkAction },
  remove: { perform: id => removePlatformContainerAction(id), eligible: () => true }
}

const bulkContainerTitleKeys = {
  start: { successTitle: 'bulkStarted', failureTitle: 'bulkStartFailed' },
  stop: { successTitle: 'bulkStopped', failureTitle: 'bulkStopFailed' },
  remove: { successTitle: 'bulkRemoved', failureTitle: 'bulkRemoveFailed' }
} as const satisfies Record<ContainerBulkActionType, { successTitle: string; failureTitle: string }>

/** The selected containers each bulk action applies to. Ineligible containers are skipped, not counted. */
const selectBulkContainerTargets = (containers: readonly PlatformContainer[]) => ({
  start: containers.filter(bulkContainerActions.start.eligible),
  stop: containers.filter(bulkContainerActions.stop.eligible),
  remove: containers.filter(bulkContainerActions.remove.eligible)
})

export const useRuntimeContainerActions = ({
  selectedContainers,
  deselectItems,
  refresh
}: {
  selectedContainers: PlatformContainer[]
  deselectItems: (ids: ReadonlySet<string>) => void
  refresh: () => void
}) => {
  const t = useTranslations('platform.containers.toast')
  const failureText = useFailureText()
  const [pendingAction, setPendingAction] = useState<PendingContainerAction>(null)
  const [pendingBulkAction, setPendingBulkAction] = useState<ContainerBulkActionType | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  const runContainerAction = async () => {
    if (!pendingAction) return

    setBusyId(pendingAction.container.id)
    try {
      if (pendingAction.type === 'stop') {
        unwrapActionResult(await stopPlatformContainerAction(pendingAction.container.id))
        toast({ title: t('stopped'), variant: 'success' })
      } else {
        unwrapActionResult(await removePlatformContainerAction(pendingAction.container.id))
        toast({ title: t('removed'), variant: 'success' })
      }
      setPendingAction(null)
      refresh()
    } catch (caughtError) {
      toast({
        title: pendingAction.type === 'stop' ? t('stopFailed') : t('removeFailed'),
        ...failureText.toastFields(caughtError),
        variant: 'danger'
      })
    } finally {
      setBusyId(null)
    }
  }

  /** Starting is reversible and needs no confirmation. */
  const startContainer = async (container: PlatformContainer) => {
    if (busyId) return

    setBusyId(container.id)
    try {
      unwrapActionResult(await startPlatformContainerAction(container.id))
      toast({ title: t('started'), variant: 'success' })
      refresh()
    } catch (caughtError) {
      toast({ title: t('startFailed'), ...failureText.toastFields(caughtError), variant: 'danger' })
    } finally {
      setBusyId(null)
    }
  }

  const bulkTargets = selectBulkContainerTargets(selectedContainers)

  const runBulkContainerAction = async (type: ContainerBulkActionType) => {
    const targets = bulkTargets[type]
    if (busyId || targets.length === 0) return

    setBusyId('bulk')
    try {
      const { perform } = bulkContainerActions[type]
      const { succeededIds } = await runBulkPerItem(failureText, targets, container => perform(container.id), {
        successTitle: t(bulkContainerTitleKeys[type].successTitle),
        failureTitle: t(bulkContainerTitleKeys[type].failureTitle)
      })
      deselectItems(succeededIds)
      setPendingBulkAction(null)
      refresh()
    } finally {
      setBusyId(null)
    }
  }

  return {
    pendingAction,
    setPendingAction,
    pendingBulkAction,
    setPendingBulkAction,
    busyId,
    runContainerAction,
    startContainer,
    bulkTargets,
    runBulkContainerAction
  }
}
