'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import {
  removePlatformContainerAction,
  removePlatformContainersAction,
  startPlatformContainerAction,
  startPlatformContainersAction,
  stopPlatformContainerAction,
  stopPlatformContainersAction
} from '@/server/orchestrator/platform/container-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { dockerRowId } from '@/shared/model/platform/docker-host'
import { needsRefreshAfterBulk, runBulkAction } from '@/shared/ui/data-grid/run-bulk-action'
import {
  canStartPlatformContainer,
  shouldStopContainerInBulkAction,
  type ContainerBulkActionType
} from '../components/runtime-containers-section-model'
import type { ActionResult } from '@/shared/actions/action-result'
import type { DockerResourceRef, OnDockerHost, PlatformContainer } from '@/shared/contracts/platform'

type ContainerRow = OnDockerHost<PlatformContainer>
type PendingContainerAction = { type: 'stop' | 'remove'; container: ContainerRow } | null

interface BulkContainerAction {
  perform: (containers: DockerResourceRef[]) => Promise<ActionResult<ActionResult<unknown>[]>>
  eligible: (container: PlatformContainer) => boolean
}

const bulkContainerActions: Record<ContainerBulkActionType, BulkContainerAction> = {
  start: { perform: startPlatformContainersAction, eligible: canStartPlatformContainer },
  stop: { perform: stopPlatformContainersAction, eligible: shouldStopContainerInBulkAction },
  remove: { perform: removePlatformContainersAction, eligible: () => true }
}

const bulkContainerTitleKeys = {
  start: { successTitle: 'bulkStarted', failureTitle: 'bulkStartFailed' },
  stop: { successTitle: 'bulkStopped', failureTitle: 'bulkStopFailed' },
  remove: { successTitle: 'bulkRemoved', failureTitle: 'bulkRemoveFailed' }
} as const satisfies Record<ContainerBulkActionType, { successTitle: string; failureTitle: string }>

/** What an action names: the container and its host, without the rest of the row. */
const containerRef = ({ hostId, id }: ContainerRow): DockerResourceRef => ({ hostId, id })

/** The selected containers each bulk action applies to. Ineligible containers are skipped, not counted. */
const selectBulkContainerTargets = (containers: readonly ContainerRow[]) => ({
  start: containers.filter(bulkContainerActions.start.eligible),
  stop: containers.filter(bulkContainerActions.stop.eligible),
  remove: containers.filter(bulkContainerActions.remove.eligible)
})

export const useRuntimeContainerActions = ({
  selectedContainers,
  deselectItems,
  refresh
}: {
  selectedContainers: ContainerRow[]
  /** Takes the row ids that `dockerRowId` makes. */
  deselectItems: (rowIds: ReadonlySet<string>) => void
  refresh: () => void
}) => {
  const t = useTranslations('platform.containers.toast')
  const failureText = useFailureText()
  const [pendingAction, setPendingAction] = useState<PendingContainerAction>(null)
  const [pendingBulkAction, setPendingBulkAction] = useState<ContainerBulkActionType | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  const runContainerAction = async () => {
    if (!pendingAction) return

    const target = containerRef(pendingAction.container)
    setBusyId(dockerRowId(target))
    try {
      if (pendingAction.type === 'stop') {
        unwrapActionResult(await stopPlatformContainerAction(target))
        toast({ title: t('stopped'), variant: 'success' })
      } else {
        unwrapActionResult(await removePlatformContainerAction(target))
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
  const startContainer = async (container: ContainerRow) => {
    if (busyId) return

    const target = containerRef(container)
    setBusyId(dockerRowId(target))
    try {
      unwrapActionResult(await startPlatformContainerAction(target))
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
      const { results, succeededIds } = await runBulkAction(
        failureText,
        targets.map(container => ({ id: dockerRowId(container), target: containerRef(container) })),
        rows => perform(rows.map(row => row.target)),
        {
          successTitle: t(bulkContainerTitleKeys[type].successTitle),
          failureTitle: t(bulkContainerTitleKeys[type].failureTitle)
        }
      )
      deselectItems(succeededIds)
      setPendingBulkAction(null)
      if (needsRefreshAfterBulk(results)) refresh()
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
