'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { Dispatch, ReactNode, SetStateAction } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AppDefinition } from '@/features/applications/domain/app-definition'
import { mergeApplicationDetailRefresh } from '@/features/applications/domain/app-mapper'
import { getAppRefreshIntervalMs } from '@/features/applications/domain/refresh'
import {
  useStartupFirstFrame,
  type ViewerStartupDurations
} from '@/features/applications/viewer/diagnostics/use-startup-first-frame'
import {
  loadViewerSettings,
  saveViewerSettings,
  viewerSettingsFromDefaults,
  viewerSettingsStorageKey
} from '@/features/applications/viewer/settings/viewer-settings'
import { useHydrated } from '@/hooks/use-hydrated'
import { useValueChange } from '@/hooks/use-value-change'
import { getBff } from '@/lib/http/bff'
import { rememberRecentAppAction } from '@/server/recent-apps/actions'
import { ActionResultError } from '@/shared/actions/action-result'
import { notifyRecentAppsUpdated } from '@/shared/model/recent-apps/recent-apps'
import { hasPermission } from '@/shared/permissions/permissions'
import { ownedViewerCapabilities } from '@/shared/permissions/viewer-capabilities'
import type { ViewerSettings } from '@/features/applications/viewer/settings/viewer-settings'
import type { ApplicationDetailRefresh } from '@/shared/contracts/application'
import type { OrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import type { PermissionMap } from '@/shared/permissions/permissions'
import type { ViewerFrameObservation } from '@rebroid/core/android/viewer-stream'

type ApplicationViewerContextValue = {
  app?: AppDefinition
  startupFirstFrameAt?: number
  viewerStartup?: ViewerStartupDurations
  recordStartupFirstFrame?: (observation?: ViewerFrameObservation, requestAt?: number) => void
  canAttach: boolean
  canCaptureScreenshot: boolean
  canControlViewer: boolean
  canViewInfrastructure: boolean
  canViewAuditActivity: boolean
  canStartCurrentApp: boolean
  initialSettings: OrchestratorUiSettings
  isForeignOwnedApp: boolean
  permissions: PermissionMap
  setApp: Dispatch<SetStateAction<AppDefinition | undefined>>
  setViewerSettings: Dispatch<SetStateAction<ViewerSettings>>
  viewerSettings: ViewerSettings
  viewerSettingsHydrated?: boolean
}

export const ApplicationViewerContext = createContext<ApplicationViewerContextValue | null>(null)

const isEditableElement = (target: EventTarget | null) => {
  if (!(target instanceof HTMLElement)) {
    return false
  }

  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    target.isContentEditable
  )
}

const detailAccessLost = (error: unknown) =>
  error instanceof ActionResultError && ['unauthenticated', 'forbidden', 'not_found'].includes(error.failure.code)

export const ApplicationViewerProvider = ({
  app,
  children,
  currentOwnerUserId,
  initialSettings,
  isAdmin,
  permissions
}: {
  app?: AppDefinition
  children: ReactNode
  currentOwnerUserId: string
  initialSettings: OrchestratorUiSettings
  isAdmin: boolean
  permissions: PermissionMap
}) => {
  const [currentApp, setCurrentApp] = useState(app)
  const viewerSettingsHydrated = useHydrated()
  // Stored settings are read after hydration so the server and first client render agree.
  const baseViewerSettings = useMemo(
    () =>
      viewerSettingsHydrated && window.localStorage.getItem(viewerSettingsStorageKey) !== null
        ? loadViewerSettings()
        : viewerSettingsFromDefaults(initialSettings),
    [initialSettings, viewerSettingsHydrated]
  )
  const [storedViewerSettings, setStoredViewerSettings] = useState<ViewerSettings>()
  const viewerSettings = storedViewerSettings ?? baseViewerSettings
  const setViewerSettings: Dispatch<SetStateAction<ViewerSettings>> = useCallback(
    action =>
      setStoredViewerSettings(current => {
        const previous = current ?? baseViewerSettings
        return typeof action === 'function' ? action(previous) : action
      }),
    [baseViewerSettings]
  )
  const {
    firstFrameAt: startupFirstFrameAt,
    viewerStartup,
    recordFirstFrame: recordStartupFirstFrame
  } = useStartupFirstFrame(currentApp)
  const currentAppId = currentApp?.id
  const refreshIntervalMs = getAppRefreshIntervalMs(currentApp)
  const isForeignOwnedApp = Boolean(isAdmin && currentApp && currentApp.ownerUserId !== currentOwnerUserId)
  const canStartCurrentApp = !isForeignOwnedApp && hasPermission(permissions, 'applications:start')
  const viewerCapabilities = ownedViewerCapabilities(permissions, isForeignOwnedApp)

  useValueChange([app], () => {
    setCurrentApp(current => {
      if (app && current?.id === app.id && current.updatedAt > app.updatedAt) return current
      return app
    })
  })

  useEffect(() => {
    if (storedViewerSettings) saveViewerSettings(storedViewerSettings)
  }, [storedViewerSettings])

  useEffect(() => {
    if (currentAppId) {
      void rememberRecentAppAction(currentAppId)
        .then(notifyRecentAppsUpdated)
        .catch(() => undefined)
    }
  }, [currentAppId])

  useEffect(() => {
    const blurFocusedEditorOutsideEditableTarget = (target: EventTarget | null) => {
      const activeElement = document.activeElement
      if (!(activeElement instanceof HTMLElement) || !isEditableElement(activeElement) || isEditableElement(target)) {
        return false
      }

      activeElement.blur()
      return true
    }

    const handlePointerDown = (event: PointerEvent) => {
      blurFocusedEditorOutsideEditableTarget(event.target)
    }

    const handleContextMenu = (event: MouseEvent) => {
      if (blurFocusedEditorOutsideEditableTarget(event.target)) {
        event.preventDefault()
      }
    }

    document.addEventListener('pointerdown', handlePointerDown, true)
    document.addEventListener('contextmenu', handleContextMenu, true)

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true)
      document.removeEventListener('contextmenu', handleContextMenu, true)
    }
  }, [])

  // Each refresh is merged into the locally updated app as it arrives: merges are revision-guarded and cumulative, so
  // they cannot be derived from the latest response alone.
  useQuery({
    queryKey: ['application-detail', currentOwnerUserId, currentAppId],
    queryFn: async ({ signal }) => {
      const appId = currentAppId!
      const revision = currentApp?.detailRevision
      const query = revision ? `?${new URLSearchParams({ revision })}` : ''
      try {
        const result = await getBff<ApplicationDetailRefresh>(
          `/api/bff/devices/${encodeURIComponent(appId)}/detail${query}`,
          signal
        )
        setCurrentApp(current =>
          current?.id === appId ? mergeApplicationDetailRefresh(current, result, revision) : current
        )
        return { ...result, revision }
      } catch (cause) {
        if (detailAccessLost(cause)) setCurrentApp(current => (current?.id === appId ? undefined : current))
        throw cause
      }
    },
    initialData: { app: null, state: null, revision: undefined },
    enabled: Boolean(currentAppId),
    refetchOnMount: false,
    refetchInterval: refreshIntervalMs ?? false,
    gcTime: 0,
    retry: (count, failure) => count < 2 && !detailAccessLost(failure)
  })

  return (
    <ApplicationViewerContext.Provider
      value={{
        app: currentApp,
        startupFirstFrameAt,
        viewerStartup,
        recordStartupFirstFrame,
        canAttach: !isForeignOwnedApp,
        canCaptureScreenshot: viewerCapabilities.screenshot,
        canControlViewer: viewerCapabilities.control,
        canStartCurrentApp,
        canViewInfrastructure: isAdmin,
        canViewAuditActivity: isAdmin,
        initialSettings,
        isForeignOwnedApp,
        permissions,
        setApp: setCurrentApp,
        setViewerSettings,
        viewerSettingsHydrated,
        viewerSettings
      }}
    >
      {children}
    </ApplicationViewerContext.Provider>
  )
}

export const useApplicationViewerContext = () => {
  const context = useContext(ApplicationViewerContext)

  if (!context) {
    throw new Error('useApplicationViewerContext must be used within ApplicationViewerProvider')
  }

  return context
}

export const useApplicationViewerApp = () => {
  const context = useApplicationViewerContext()

  if (!context.app) {
    throw new Error('useApplicationViewerApp requires an available application')
  }

  return { ...context, app: context.app }
}
