import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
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
  summarizeBulkStopAppsResult
} from '@/features/applications/list/model/apps-list-selection'
import { toast } from '@/hooks/use-toast'
import { failureToastFields } from '@/lib/error-utils'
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
import type { AppsListContextValue, BulkAction, BulkAppProgress, PendingAppAction } from './apps-list-context'
import type { AppGalleryItem, ApplicationGalleryRow } from '@/shared/contracts/application-gallery'
import type { OrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'

export const useAppsListController = ({
  canStop,
  canDelete,
  currentOwnerUserId,
  yourApps,
  appsLoadedAt,
  inventoryFilter,
  orchestratorError,
  initialSettings
}: {
  canStop: boolean
  canDelete: boolean
  currentOwnerUserId: string
  orchestratorError?: string | null
  inventoryFilter: (app: AppGalleryItem) => boolean
  yourApps: AppGalleryItem[]
  appsLoadedAt?: number
  initialSettings: OrchestratorUiSettings
}) => {
  const refreshOverrideTimeoutMs = 60_000
  const [apps, setApps] = useState(yourApps)
  const [isManaging, setIsManaging] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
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

  useEffect(() => {
    setSelectedIds(current => retainVisibleSelectedIds(apps, current))

    if (apps.length === 0) {
      setIsManaging(false)
    }
  }, [apps])

  const {
    data: refreshedApps,
    isFetched,
    error: queryError,
    refetch: refreshManaged,
    isError: refreshError
  } = useQuery({
    queryKey: ['applications', 'list', currentOwnerUserId, appsLoadedAt],
    queryFn: ({ signal }) => getBff<ApplicationGalleryRow[]>('/api/bff/devices', signal),
    initialData: () =>
      appsLoadedAt === undefined
        ? undefined
        : yourApps.map(app => ({ ...app, updatedAt: app.updatedAt.toISOString() })),
    initialDataUpdatedAt: appsLoadedAt,
    staleTime: refreshIntervalMs,
    refetchInterval: refreshIntervalMs
  })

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
        title: 'Could not start app',
        ...failureToastFields(error),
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
        title: 'Could not stop app',
        ...failureToastFields(error),
        variant: 'danger'
      })
    }
  }

  const requestDeletion = async (app: AppGalleryItem, removeDataOnDelete: boolean, refreshPages = true) => {
    const acknowledgement = unwrapActionResult(
      await requestApplicationDeletionAction(app.id, removeDataOnDelete, { refreshPages })
    )
    if (acknowledgement.deleted) removeApp(app.id)
    else updateApp(optimisticRemovingApp(app), true, app.updatedAt.getTime())
    return app.id
  }

  const deleteApp = async (app: AppGalleryItem) => {
    try {
      updateApp(optimisticRemovingApp(app), true)
      await requestDeletion(app, settings.removeDataOnDelete)
      notifyRecentAppsUpdated()
    } catch (error) {
      updateApp(app)
      toast({
        title: 'Could not delete app',
        ...failureToastFields(error),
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

  const clearSelection = () => setSelectedIds(new Set<string>())
  const exitManageMode = () => {
    setIsManaging(false)
    clearSelection()
  }

  const accessDenied =
    queryError instanceof ActionResultError && ['unauthenticated', 'forbidden'].includes(queryError.failure.code)
  const sortedApps = useMemo(() => (accessDenied ? [] : apps.toSorted(compareAppNames)), [accessDenied, apps])
  const visibleApps = useMemo(() => sortedApps.filter(inventoryFilter), [sortedApps, inventoryFilter])
  const visibleSelectedIds = retainVisibleSelectedIds(visibleApps, selectedIds)
  const { activeBulkApps, deletableSelectedApps, stoppableSelectedApps } = deriveAppsListSelection({
    apps: visibleApps,
    selectedIds: visibleSelectedIds,
    currentOwnerUserId,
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
    if (!bulkAction || activeBulkApps.length === 0 || bulkInFlight.current) return
    const requestedApps = activeBulkApps
    const removeDataOnDelete = settings.removeDataOnDelete
    const stopping = bulkAction === 'stop'
    bulkInFlight.current = true
    setBulkProgress({ apps: requestedApps, removeDataOnDelete, accepted: 0, failed: 0 })
    const updateProgress = (outcome: 'accepted' | 'failed') => {
      setBulkProgress(current => current && { ...current, [outcome]: current[outcome] + 1 })
    }

    try {
      const optimisticApp = stopping ? optimisticStoppingApp : optimisticRemovingApp
      requestedApps.forEach(app => updateApp(optimisticApp(app), true))
      const results = await Promise.allSettled(
        requestedApps.map(async app => {
          try {
            if (stopping) {
              const command = unwrapActionResult(await requestApplicationStopAction(app.id, { refreshPages: false }))
              updateApp(applyGalleryPowerAcknowledgement(app, command), true, app.updatedAt.getTime())
            } else {
              await requestDeletion(app, removeDataOnDelete, false)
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
      toast(
        stopping
          ? summarizeBulkStopAppsResult(results)
          : summarizeBulkDeleteAppsResult(results, fulfilledBulkDeleteAppIds(results))
      )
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
    managedUnavailable: refreshError || (Boolean(orchestratorError) && refreshedApps === undefined),
    contextValue,
    hasApps: sortedApps.length > 0
  }
}
