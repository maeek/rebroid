import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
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
import {
  deriveAppsListSelection,
  fulfilledBulkDeleteAppIds,
  summarizeBulkDeleteAppsResult,
  summarizeBulkStartAppsResult,
  summarizeBulkStopAppsResult,
  type BulkResultTranslator
} from '@/features/applications/list/model/apps-list-selection'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { getBff } from '@/lib/http/bff'
import {
  requestApplicationDeletionAction,
  requestApplicationStartAction,
  requestApplicationStopAction
} from '@/server/orchestrator/applications/actions/lifecycle/lifecycle-actions'
import { ActionResultError, unwrapActionResult } from '@/shared/actions/action-result'
import { toAppGalleryItem } from '@/shared/contracts/application-gallery'
import { compareAppNames } from '@/shared/model/applications/app-sort'
import { notifyRecentAppsUpdated } from '@/shared/model/recent-apps/recent-apps'
import { useOrchestratorUiSettings } from '@/shared/model/settings/use-orchestrator-ui-settings'
import { retainVisibleSelectedIds } from '@/shared/model/visible-selection'
import { useRowSelection } from '@/shared/ui/data-grid/use-row-selection'
import type {
  AppsListContextValue,
  BulkAction,
  BulkAppProgress,
  BulkRunAction,
  PendingAppAction
} from './apps-list-context'
import type { AppGalleryItem, ApplicationGalleryRow } from '@/shared/contracts/application-gallery'
import type { OrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'

export const useAppsListController = ({
  androidEnabled,
  canStart = false,
  canStop,
  canDelete,
  currentOwnerUserId,
  yourApps,
  appsLoadedAt,
  inventoryFilter,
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
  yourApps: AppGalleryItem[]
  appsLoadedAt?: number
  initialSettings: OrchestratorUiSettings
}) => {
  const t = useTranslations('applications.list')
  const bulkResultT = useTranslations('applications.list.bulkResult')
  const failureText = useFailureText()
  const refreshOverrideTimeoutMs = 60_000
  const [apps, setApps] = useState(yourApps)
  const [isManaging, setIsManaging] = useState(false)
  const { selectedIds, setSelectedIds, clearSelection } = useRowSelection(apps)
  const [bulkAction, setBulkAction] = useState<BulkAction | null>(null)
  const [pendingAppAction, setPendingAppAction] = useState<PendingAppAction | null>(null)
  const [bulkProgress, setBulkProgress] = useState<BulkAppProgress | null>(null)
  const router = useRouter()
  const bulkInFlight = useRef(false)
  const isBulkWorking = bulkProgress !== null
  const pendingRefreshOverridesRef = useRef<Map<string, AppsListRefreshOverride>>(new Map())
  const hiddenRemovingIdsRef = useRef<Set<string>>(new Set())
  const settings = useOrchestratorUiSettings(initialSettings)
  const refreshIntervalMs = getAppsRefreshIntervalMs(apps, settings.appListRefreshIntervalSeconds * 1000)

  if (isManaging && apps.length === 0) setIsManaging(false)

  const {
    data: refreshedApps,
    isFetched,
    error: queryError,
    refetch: refreshManaged,
    isError: refreshError
  } = useQuery({
    queryKey: ['applications', 'list', currentOwnerUserId, appsLoadedAt],
    queryFn: ({ signal }) => getBff<ApplicationGalleryRow[]>('/api/bff/devices', signal),
    // The orchestrator refuses the device list while Android is off.
    ...(!androidEnabled && { enabled: false }),
    initialData: () =>
      appsLoadedAt === undefined
        ? undefined
        : yourApps.map(app => ({ ...app, updatedAt: app.updatedAt.toISOString() })),
    initialDataUpdatedAt: appsLoadedAt,
    staleTime: refreshIntervalMs,
    refetchInterval: refreshIntervalMs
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

  useEffect(() => {
    if (!orchestratorError) applyRefresh(yourApps, true)
  }, [applyRefresh, yourApps, orchestratorError])

  useEffect(() => {
    if (isFetched && refreshedApps) applyRefresh(refreshedApps.map(toAppGalleryItem))
  }, [applyRefresh, isFetched, refreshedApps])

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

  const startApp = async (app: AppGalleryItem) => {
    try {
      updateApp(optimisticStartingApp(app), true)
      const command = unwrapActionResult(await requestApplicationStartAction(app.id))
      updateApp(applyGalleryPowerAcknowledgement(app, command), true, app.updatedAt.getTime())
    } catch (error) {
      updateApp(app)
      toast({
        title: t('toast.startFailed'),
        ...failureText.toastFields(error),
        variant: 'danger'
      })
    }
  }

  const stopApp = async (app: AppGalleryItem) => {
    try {
      updateApp(optimisticStoppingApp(app), true)
      const command = unwrapActionResult(await requestApplicationStopAction(app.id))
      updateApp(applyGalleryPowerAcknowledgement(app, command), true, app.updatedAt.getTime())
      notifyRecentAppsUpdated()
    } catch (error) {
      updateApp(app)
      toast({
        title: t('toast.stopFailed'),
        ...failureText.toastFields(error),
        variant: 'danger'
      })
    }
  }

  const requestDeletion = async (app: AppGalleryItem, refreshPages = true) => {
    const acknowledgement = unwrapActionResult(await requestApplicationDeletionAction(app.id, { refreshPages }))
    if (acknowledgement.deleted) removeApp(app.id)
    else updateApp(optimisticRemovingApp(app), true, app.updatedAt.getTime())
    return app.id
  }

  const deleteApp = async (app: AppGalleryItem) => {
    try {
      updateApp(optimisticRemovingApp(app), true)
      await requestDeletion(app)
      notifyRecentAppsUpdated()
    } catch (error) {
      updateApp(app)
      toast({
        title: t('toast.deleteFailed'),
        ...failureText.toastFields(error),
        variant: 'danger'
      })
    }
  }

  const toggleSelected = (id: string) => {
    setSelectedIds(current => {
      const next = new Set(current)

      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }

      return next
    })
  }

  const exitManageMode = () => {
    setIsManaging(false)
    clearSelection()
  }

  const accessDenied =
    queryError instanceof ActionResultError && ['unauthenticated', 'forbidden'].includes(queryError.failure.code)
  const sortedApps = useMemo(() => (accessDenied ? [] : apps.toSorted(compareAppNames)), [accessDenied, apps])
  const visibleApps = useMemo(() => sortedApps.filter(inventoryFilter), [sortedApps, inventoryFilter])
  const visibleSelectedIds = retainVisibleSelectedIds(visibleApps, selectedIds)
  const { activeBulkApps, deletableSelectedApps, startableSelectedApps, stoppableSelectedApps } =
    deriveAppsListSelection({
      apps: visibleApps,
      selectedIds: visibleSelectedIds,
      currentOwnerUserId,
      canStart,
      canStop,
      canDelete,
      bulkAction
    })
  const allSelected = visibleApps.length > 0 && visibleSelectedIds.size === visibleApps.length

  const finishBulkAction = (requestedApps: AppGalleryItem[], results: PromiseSettledResult<unknown>[]) => {
    const failedIds = requestedApps.filter((_, index) => results[index]?.status === 'rejected').map(app => app.id)
    setBulkAction(null)
    if (failedIds.length > 0) setSelectedIds(new Set(failedIds))
    else exitManageMode()
  }

  const confirmBulkAction = async () => {
    if (!bulkAction) return
    await runBulkAction(bulkAction, activeBulkApps)
  }

  const runBulkAction = async (action: BulkRunAction, requestedApps: AppGalleryItem[]) => {
    if (requestedApps.length === 0 || bulkInFlight.current) return
    const removeDataOnDelete = settings.removeDataOnDelete
    bulkInFlight.current = true
    setBulkProgress({ apps: requestedApps, removeDataOnDelete, accepted: 0, failed: 0 })
    const updateProgress = (outcome: 'accepted' | 'failed') => {
      setBulkProgress(current => current && { ...current, [outcome]: current[outcome] + 1 })
    }

    try {
      const optimisticApp = optimisticApps[action]
      requestedApps.forEach(app => updateApp(optimisticApp(app), true))
      const results = await Promise.allSettled(
        requestedApps.map(async app => {
          try {
            if (action === 'delete') {
              await requestDeletion(app, false)
            } else {
              const command = unwrapActionResult(
                action === 'stop'
                  ? await requestApplicationStopAction(app.id, { refreshPages: false })
                  : await requestApplicationStartAction(app.id)
              )
              updateApp(applyGalleryPowerAcknowledgement(app, command), true, app.updatedAt.getTime())
            }
            updateProgress('accepted')
            return app.id
          } catch (error) {
            updateApp(app)
            updateProgress('failed')
            throw error
          }
        })
      )

      if (results.some(result => result.status === 'fulfilled')) {
        notifyRecentAppsUpdated()
        router.refresh()
      }
      toast(summarizeBulkRun(bulkResultT, action, results))
      finishBulkAction(requestedApps, results)
    } finally {
      bulkInFlight.current = false
      setBulkProgress(null)
    }
  }

  const contextValue: AppsListContextValue = {
    activeBulkApps,
    allSelected,
    bulkAction,
    bulkProgress,
    canStart,
    canStop,
    canDelete,
    closeBulkAction: () => {
      if (!bulkInFlight.current) {
        setBulkAction(null)
      }
    },
    confirmBulkAction,
    deleteApp,
    deletableSelectedCount: deletableSelectedApps.length,
    exitManageMode,
    isBulkWorking,
    isManaging,
    openBulkAction: action => {
      if (bulkInFlight.current) return
      if (action === 'start') {
        void runBulkAction('start', startableSelectedApps)
        return
      }
      if (action === 'stop' ? stoppableSelectedApps.length > 0 : deletableSelectedApps.length > 0) {
        setBulkAction(action)
      }
    },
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
        if (!canStop || pendingAppAction.app.ownerUserId !== currentOwnerUserId) return
        await stopApp(pendingAppAction.app)
        return
      }

      if (canDelete) await deleteApp(pendingAppAction.app)
    },
    removeDataOnDelete: settings.removeDataOnDelete,
    selectedIds: visibleSelectedIds,
    selectionCount: visibleSelectedIds.size,
    startApp,
    startManaging: initialId => {
      setSelectedIds(initialId ? new Set([initialId]) : new Set())
      setIsManaging(true)
    },
    startableSelectedCount: startableSelectedApps.length,
    stopApp,
    stoppableSelectedCount: stoppableSelectedApps.length,
    toggleSelected,
    clearSelection,
    selectAll: () => setSelectedIds(new Set(visibleApps.map(device => device.id)))
  }

  return {
    allApps: sortedApps,
    visibleApps,
    refreshManaged,
    managedUnavailable: androidEnabled
      ? refreshError || (Boolean(orchestratorError) && refreshedApps === undefined)
      : Boolean(orchestratorError),
    contextValue
  }
}

const optimisticApps = {
  start: optimisticStartingApp,
  stop: optimisticStoppingApp,
  delete: optimisticRemovingApp
} satisfies Record<BulkRunAction, (app: AppGalleryItem) => AppGalleryItem>

const summarizeBulkRun = (t: BulkResultTranslator, action: BulkRunAction, results: PromiseSettledResult<string>[]) => {
  if (action === 'start') return summarizeBulkStartAppsResult(t, results)
  if (action === 'stop') return summarizeBulkStopAppsResult(t, results)
  return summarizeBulkDeleteAppsResult(t, results, fulfilledBulkDeleteAppIds(results))
}
