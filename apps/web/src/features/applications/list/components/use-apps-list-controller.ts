import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { getAppsRefreshIntervalMs } from '@/features/applications/domain/refresh'
import {
  applyGalleryPowerAcknowledgement,
  optimisticRemovingApp,
  optimisticStartingApp,
  optimisticStoppingApp
} from '@/features/applications/list/model/apps-list-optimistic-state'
import {
  mergeAppsListRefresh,
  type AppsListRefreshOverride
} from '@/features/applications/list/model/apps-list-refresh'
import { bulkDeviceTargets } from '@/features/applications/list/model/apps-list-selection'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { getBff } from '@/lib/http/bff'
import {
  deleteApplicationsAction,
  requestApplicationDeletionAction,
  requestApplicationStartAction,
  requestApplicationStopAction,
  startApplicationsAction,
  stopApplicationsAction
} from '@/server/orchestrator/applications/actions/lifecycle/lifecycle-actions'
import { ActionResultError, unwrapActionResult } from '@/shared/actions/action-result'
import { toAppGalleryItem } from '@/shared/contracts/application-gallery'
import { compareAppNames } from '@/shared/model/applications/app-sort'
import { useLiveQueryOptions } from '@/shared/model/live/use-live-query-options'
import { notifyRecentAppsUpdated } from '@/shared/model/recent-apps/recent-apps'
import { useOrchestratorUiSettings } from '@/shared/model/settings/use-orchestrator-ui-settings'
import { runBulkAction } from '@/shared/ui/data-grid/run-bulk-action'
import type { AppsListContextValue, PendingAppAction } from './apps-list-context'
import type { ApplicationPowerAcknowledgement } from '@/shared/contracts/application'
import type { AppGalleryItem, ApplicationGalleryRow } from '@/shared/contracts/application-gallery'
import type {
  BulkMachineActionId,
  InventorySelection,
  MachineSelectionPart
} from '@/shared/model/machines/machine-inventory'
import type { OrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'

type DeletionOutcome = { deleted: boolean }
type BulkDeviceAction = Exclude<BulkMachineActionId, 'shutdown'>

export const useAppsListController = ({
  androidEnabled,
  canStart = false,
  canStop,
  canDelete,
  currentOwnerUserId,
  yourApps,
  appsLoadedAt,
  inventoryFilter,
  selection,
  orchestratorError,
  initialSettings
}: {
  /** From the page's own read: the layout keeps its flags across navigation, so they can be older. */
  androidEnabled: boolean
  canStart?: boolean
  canStop: boolean
  canDelete: boolean
  currentOwnerUserId: string
  orchestratorError?: string | null
  inventoryFilter: (app: AppGalleryItem) => boolean
  selection: InventorySelection
  yourApps: AppGalleryItem[]
  appsLoadedAt?: number
  initialSettings: OrchestratorUiSettings
}) => {
  const t = useTranslations('applications.list')
  const failureText = useFailureText()
  const refreshOverrideTimeoutMs = 60_000
  const [apps, setApps] = useState(yourApps)
  const [pendingAppAction, setPendingAppAction] = useState<PendingAppAction | null>(null)
  const [isBulkWorking, setIsBulkWorking] = useState(false)
  const router = useRouter()
  const queryClient = useQueryClient()
  const pendingRefreshOverridesRef = useRef<Map<string, AppsListRefreshOverride>>(new Map())
  const hiddenRemovingIdsRef = useRef<Set<string>>(new Set())
  const settings = useOrchestratorUiSettings(initialSettings)
  const refreshIntervalMs = getAppsRefreshIntervalMs(apps, settings.appListRefreshIntervalSeconds * 1000)

  const listQueryKey = ['applications', 'list', currentOwnerUserId]
  const {
    data: refreshedApps,
    dataUpdatedAt,
    isFetched,
    error: queryError,
    refetch: refreshManaged,
    isError: refreshError
  } = useQuery({
    queryKey: [...listQueryKey, appsLoadedAt],
    queryFn: ({ signal }) => getBff<ApplicationGalleryRow[]>('/api/bff/devices', signal),
    // The orchestrator refuses the device list while Android is off.
    ...(!androidEnabled && { enabled: false }),
    initialData: () =>
      appsLoadedAt === undefined
        ? undefined
        : yourApps.map(app => ({ ...app, updatedAt: app.updatedAt.toISOString() })),
    initialDataUpdatedAt: appsLoadedAt,
    ...useLiveQueryOptions(['devices'], refreshIntervalMs)
  })

  // A conflict means Android was turned off after this page loaded, so read the page again and let it stop the poll.
  useEffect(() => {
    if (queryError instanceof ActionResultError && queryError.failure.code === 'conflict') router.refresh()
  }, [queryError, router])

  const applyRefresh = useCallback((refreshed: AppGalleryItem[], useRefreshedPresentation = false) => {
    setApps(current => {
      const { apps: nextApps, expiredOverrideIds } = mergeAppsListRefresh({
        currentApps: current,
        refreshedApps: refreshed,
        hiddenRemovingIds: hiddenRemovingIdsRef.current,
        pendingOverrides: pendingRefreshOverridesRef.current,
        nowMs: Date.now(),
        useRefreshedPresentation
      })

      expiredOverrideIds.forEach(id => pendingRefreshOverridesRef.current.delete(id))

      return nextApps
    })
  }, [])

  // Before the browser paints: a list that arrives late must not show the page of an empty one first.
  useLayoutEffect(() => {
    if (!orchestratorError) applyRefresh(yourApps, true)
  }, [applyRefresh, yourApps, orchestratorError])

  // An unchanged answer keeps its identity, but must still replace what a failed action put back.
  useEffect(() => {
    if (isFetched && refreshedApps) applyRefresh(refreshedApps.map(toAppGalleryItem))
  }, [applyRefresh, isFetched, refreshedApps, dataUpdatedAt])

  /**
   * The state an action leaves on screen may be old by now: a failed one may still have changed its device, and the
   * device may have moved on before an accepted one was answered. The change that says so is not announced twice.
   */
  const rereadList = () => void queryClient.invalidateQueries({ queryKey: listQueryKey })

  const updateApp = (updatedApp: AppGalleryItem, preserveDuringRefresh = false, acknowledgedAfter?: number) => {
    if (preserveDuringRefresh) {
      pendingRefreshOverridesRef.current.set(updatedApp.id, {
        app: updatedApp,
        expiresAt: Date.now() + refreshOverrideTimeoutMs,
        acknowledgedAfter
      })
    } else {
      pendingRefreshOverridesRef.current.delete(updatedApp.id)
    }

    setApps(current => current.map(app => (app.id === updatedApp.id ? updatedApp : app)))
  }

  const removeApp = (appId: string) => {
    pendingRefreshOverridesRef.current.delete(appId)
    hiddenRemovingIdsRef.current.add(appId)
    setApps(current => current.filter(item => item.id !== appId))
  }

  const acceptPower = (app: AppGalleryItem, command: ApplicationPowerAcknowledgement) =>
    updateApp(applyGalleryPowerAcknowledgement(app, command), true, app.updatedAt.getTime())

  const acceptDeletion = (app: AppGalleryItem, { deleted }: DeletionOutcome) => {
    if (deleted) removeApp(app.id)
    else updateApp(optimisticRemovingApp(app), true, app.updatedAt.getTime())
  }

  const startApp = async (app: AppGalleryItem) => {
    try {
      updateApp(optimisticStartingApp(app), true)
      acceptPower(app, unwrapActionResult(await requestApplicationStartAction(app.id)))
    } catch (error) {
      updateApp(app)
      toast({
        title: t('toast.startFailed'),
        ...failureText.toastFields(error),
        variant: 'danger'
      })
    } finally {
      rereadList()
    }
  }

  const stopApp = async (app: AppGalleryItem) => {
    try {
      updateApp(optimisticStoppingApp(app), true)
      acceptPower(app, unwrapActionResult(await requestApplicationStopAction(app.id)))
      notifyRecentAppsUpdated()
    } catch (error) {
      updateApp(app)
      toast({
        title: t('toast.stopFailed'),
        ...failureText.toastFields(error),
        variant: 'danger'
      })
    } finally {
      rereadList()
    }
  }

  const deleteApp = async (app: AppGalleryItem) => {
    try {
      updateApp(optimisticRemovingApp(app), true)
      acceptDeletion(app, unwrapActionResult(await requestApplicationDeletionAction(app.id)))
      notifyRecentAppsUpdated()
    } catch (error) {
      updateApp(app)
      toast({
        title: t('toast.deleteFailed'),
        ...failureText.toastFields(error),
        variant: 'danger'
      })
    } finally {
      rereadList()
    }
  }

  const accessDenied =
    queryError instanceof ActionResultError && ['unauthenticated', 'forbidden'].includes(queryError.failure.code)
  const sortedApps = useMemo(() => (accessDenied ? [] : apps.toSorted(compareAppNames)), [accessDenied, apps])
  const visibleApps = useMemo(() => sortedApps.filter(inventoryFilter), [sortedApps, inventoryFilter])

  /** Asks nothing: the page has confirmed it. Returns the ids of the devices it worked for. */
  const runBulk = async (action: BulkDeviceAction, requestedApps: AppGalleryItem[]) => {
    setIsBulkWorking(true)
    const request = { start: startApplicationsAction, stop: stopApplicationsAction, delete: deleteApplicationsAction }[
      action
    ]
    try {
      const optimisticApp = optimisticApps[action]
      requestedApps.forEach(app => updateApp(optimisticApp(app), true))
      const { succeededIds } = await runBulkAction<AppGalleryItem, ApplicationPowerAcknowledgement | DeletionOutcome>(
        failureText,
        requestedApps,
        targets => request(targets.map(app => app.id)),
        {
          successTitle: t(`bulkResult.${action}.requested`),
          failureTitle: t(`bulkResult.${action}.failedTitle`)
        },
        (result, index) => {
          const app = requestedApps[index]
          if (!('ok' in result) || !result.ok) updateApp(app)
          else if ('deleted' in result.data) acceptDeletion(app, result.data)
          else acceptPower(app, result.data)
        }
      )
      rereadList()
      notifyRecentAppsUpdated()
      return succeededIds
    } finally {
      setIsBulkWorking(false)
    }
  }
  const targets = bulkDeviceTargets({
    apps: visibleApps,
    selectedIds: selection.ids,
    currentOwnerUserId,
    canStart,
    canStop,
    canDelete
  })
  const bulkAction = (action: BulkDeviceAction) => ({
    targets: targets[action],
    machines: targets[action].map(({ id }) => ({ kind: 'managed' as const, id })),
    run: () => runBulk(action, targets[action])
  })
  const selectionPart: MachineSelectionPart | undefined =
    canStart || canStop || canDelete
      ? {
          working: isBulkWorking,
          actions: {
            start: canStart ? bulkAction('start') : undefined,
            stop: canStop ? { ...bulkAction('stop'), asksStopImpact: true } : undefined,
            delete: canDelete
              ? {
                  ...bulkAction('delete'),
                  consequence: settings.removeDataOnDelete
                    ? t('dialog.deleteBulkWithData')
                    : t('dialog.deleteBulkKeepData')
                }
              : undefined
          }
        }
      : undefined

  const contextValue: AppsListContextValue = {
    isBulkWorking,
    openPendingAppAction: setPendingAppAction,
    pendingAppAction,
    closePendingAppAction: () => {
      if (!isBulkWorking) {
        setPendingAppAction(null)
      }
    },
    confirmPendingAppAction: async () => {
      if (!pendingAppAction) {
        return
      }

      setPendingAppAction(null)
      if (pendingAppAction.action === 'stop') {
        if (!canStop || pendingAppAction.device.ownerUserId !== currentOwnerUserId) return
        await stopApp(pendingAppAction.device)
        return
      }

      if (canDelete) await deleteApp(pendingAppAction.device)
    },
    removeDataOnDelete: settings.removeDataOnDelete,
    startApp
  }

  return {
    allApps: sortedApps,
    visibleApps,
    refreshManaged,
    managedUnavailable: androidEnabled
      ? refreshError || (Boolean(orchestratorError) && refreshedApps === undefined)
      : Boolean(orchestratorError),
    selectionPart,
    contextValue
  }
}

const optimisticApps = {
  start: optimisticStartingApp,
  stop: optimisticStoppingApp,
  delete: optimisticRemovingApp
} satisfies Record<BulkDeviceAction, (app: AppGalleryItem) => AppGalleryItem>
