'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import {
  removePlatformContainersAction,
  restartPlatformContainersAction,
  startPlatformContainersAction,
  stopPlatformContainersAction
} from '@/server/orchestrator/platform/container-actions'
import { dockerRowId } from '@/shared/model/platform/docker-host'
import { needsRefreshAfterBulk, runBulkAction } from '@/shared/ui/data-grid/run-bulk-action'
import {
  canRestartInBulkAction,
  canUpdateInBulkAction,
  type ContainerBulkActionType
} from '../components/runtime-containers-section-model'
import { containerChanges } from '../details/runtime-container-detail/container-detail-utils'
import {
  performContainerAction,
  performInstantContainerAction
} from '../details/runtime-container-detail/perform-container-action'
import type { ContainerUpdateTarget } from './use-container-updates'
import type {
  ContainerInstantAction,
  ContainerPendingAction
} from '../details/runtime-container-detail/container-detail-utils'
import type { RenameTarget } from '../details/runtime-container-detail/rename-container-dialog'
import type { ActionResult } from '@/shared/actions/action-result'
import type { DockerResourceRef, PlatformContainer } from '@/shared/contracts/platform'

type ContainerRow = PlatformContainer & { hostId: string }
type PendingContainerAction<Row> = { type: ContainerPendingAction; container: Row } | null

interface BulkContainerAction {
  perform: (containers: DockerResourceRef[]) => Promise<ActionResult<ActionResult<unknown>[]>>
  eligible: (container: PlatformContainer) => boolean
}

type AnsweredBulkAction = Exclude<ContainerBulkActionType, 'update'>

const bulkContainerActions: Record<AnsweredBulkAction, BulkContainerAction> = {
  start: { perform: startPlatformContainersAction, eligible: container => containerChanges(container).start },
  stop: { perform: stopPlatformContainersAction, eligible: container => containerChanges(container).stop },
  restart: { perform: restartPlatformContainersAction, eligible: canRestartInBulkAction },
  remove: { perform: removePlatformContainersAction, eligible: container => containerChanges(container).remove }
}

const bulkContainerTitleKeys = {
  start: { successTitle: 'bulkStarted', failureTitle: 'bulkStartFailed' },
  stop: { successTitle: 'bulkStopped', failureTitle: 'bulkStopFailed' },
  restart: { successTitle: 'bulkRestarted', failureTitle: 'bulkRestartFailed' },
  remove: { successTitle: 'bulkRemoved', failureTitle: 'bulkRemoveFailed' }
} as const satisfies Record<AnsweredBulkAction, { successTitle: string; failureTitle: string }>

/** What an action names: the container and its host, without the rest of the row. */
const containerRef = ({ hostId, id }: ContainerRow): DockerResourceRef => ({ hostId, id })

const namedTarget = (container: ContainerRow): ContainerUpdateTarget => ({
  ...containerRef(container),
  name: container.names[0] ?? container.shortId
})

/** The selected containers each bulk action applies to. Ineligible containers are skipped, not counted. */
const selectBulkContainerTargets = (containers: readonly ContainerRow[]) => ({
  start: containers.filter(bulkContainerActions.start.eligible),
  stop: containers.filter(bulkContainerActions.stop.eligible),
  restart: containers.filter(bulkContainerActions.restart.eligible),
  update: containers.filter(canUpdateInBulkAction),
  remove: containers.filter(bulkContainerActions.remove.eligible)
})

export const useRuntimeContainerActions = <Row extends ContainerRow>({
  selectedContainers,
  deselectItems,
  refresh,
  onRemoved = refresh,
  startUpdates
}: {
  selectedContainers: Row[]
  /** Takes the row ids that `dockerRowId` makes. */
  deselectItems: (rowIds: ReadonlySet<string>) => void
  refresh: () => void
  /** After the one container of a page is gone. A list refreshes. */
  onRemoved?: () => void
  /** Reports its own failures. */
  startUpdates: (targets: ContainerUpdateTarget[]) => Promise<void>
}) => {
  const t = useTranslations('platform.containers.toast')
  const tActions = useTranslations('platformDetails.container.actions')
  const failureText = useFailureText()
  const [pendingAction, setPendingAction] = useState<PendingContainerAction<Row>>(null)
  const [renaming, setRenaming] = useState<RenameTarget | null>(null)
  const [duplicating, setDuplicating] = useState<RenameTarget | null>(null)
  const [forceRemove, setForceRemove] = useState(false)
  const [pendingBulkAction, setPendingBulkAction] = useState<ContainerBulkActionType | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  const askContainerAction = (type: ContainerPendingAction, container: Row) => {
    setPendingAction({ type, container })
    setForceRemove(container.state === 'removing')
  }

  const runContainerAction = async () => {
    if (!pendingAction) return

    const { type, container } = pendingAction
    setBusyId(dockerRowId(container))
    try {
      if (type === 'update') {
        await startUpdates([namedTarget(container)])
        setPendingAction(null)
        return
      }
      await performContainerAction(type, container, { force: forceRemove })
      toast({
        title: tActions(type === 'remove' && forceRemove ? 'forceRemove.done' : `${type}.done`),
        variant: 'success'
      })
      setPendingAction(null)
      if (type === 'remove') onRemoved()
      else refresh()
    } catch (caughtError) {
      toast({
        title: tActions(`${type}.errorTitle`),
        ...failureText.toastFields(caughtError),
        variant: 'danger'
      })
    } finally {
      setBusyId(null)
    }
  }

  /** What can be undone needs no confirmation. */
  const runInstantAction = async (action: ContainerInstantAction, container: ContainerRow) => {
    if (busyId) return

    const target = containerRef(container)
    setBusyId(dockerRowId(target))
    try {
      await performInstantContainerAction(action, target)
      toast({ title: tActions(`${action}.done`), variant: 'success' })
      refresh()
    } catch (caughtError) {
      toast({ title: tActions(`${action}.errorTitle`), ...failureText.toastFields(caughtError), variant: 'danger' })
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
      if (type === 'update') {
        await startUpdates(targets.map(namedTarget))
        deselectItems(new Set(targets.map(dockerRowId)))
        setPendingBulkAction(null)
        return
      }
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
    askContainerAction,
    dismissContainerAction: () => setPendingAction(null),
    forceRemove,
    setForceRemove,
    pendingBulkAction,
    setPendingBulkAction,
    busyId,
    runContainerAction,
    runInstantAction,
    renaming,
    renameContainer: (container: Row) => setRenaming(namedTarget(container)),
    closeRename: () => setRenaming(null),
    duplicating,
    duplicateContainer: (container: Row) => setDuplicating(namedTarget(container)),
    closeDuplicate: () => setDuplicating(null),
    refresh,
    bulkTargets,
    runBulkContainerAction
  }
}
