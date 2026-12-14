'use client'

import { useMemo, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { getRedroidDisplayDimensionsFromArgs } from '@rebroid/core/android/redroid-runtime'
import { IconLoader2, IconPictureInPicture } from '@tabler/icons-react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Visible } from '@/components/ui/visible'
import { ViewerActionBar } from '@/features/applications/viewer/components/viewer-action-bar'
import { DisplayViewerProvider } from '@/features/applications/viewer/display/display-viewer-shell/display-viewer-context'
import { DisplayViewerShell } from '@/features/applications/viewer/display/display-viewer-shell/display-viewer-shell'
import { IconActionButton } from '@/features/applications/viewer/display/display-viewer-shell/surface/icon-action-button'
import {
  getViewerStartupDeadline,
  redroidViewerRefreshIntervalMs
} from '@/features/applications/viewer/display/display-viewer-startup'
import {
  buildDisplayViewerSurfaces,
  type DisplayViewerSurface
} from '@/features/applications/viewer/display/display-viewer-surfaces'
import { viewerStreamRequest } from '@/features/applications/viewer/display/display-viewer-url'
import { usePinnedViewer } from '@/features/applications/viewer/mini-player/pinned-viewer-context'
import {
  getViewerFrameClassName,
  getViewerFrameLayout,
  getViewerFrameStyle
} from '@/features/applications/viewer/player/android-viewer-layout'
import { ViewerPlaceholderScreen } from '@/features/applications/viewer/player/viewer-placeholder-screen'
import { getScrcpySessionAction } from '@/server/orchestrator/applications/actions/runtime/viewer-actions'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { StateView, type StateViewAction } from '@/shared/ui/state-view'
import { ViewerActivityKeepalive } from './viewer-activity-keepalive'
import type { AppDefinition } from '@/features/applications/domain/app-definition'
import type { ViewerOrientation } from '@/features/applications/viewer/player/android-viewer'
import type { ViewerSettings } from '@/features/applications/viewer/settings/viewer-settings'
import type { ScrcpySession, ViewerStreamRequest } from '@/shared/contracts/application'
import type {
  ViewerStreamMetricsV4,
  ViewerStreamStatus,
  ViewerFrameObservation
} from '@rebroid/core/android/viewer-stream'

type EmbeddedViewerError = {
  description: string
  requestId?: string
  recovery: 'retry' | 'app' | 'apps'
}

const sessionUnavailable: EmbeddedViewerError = {
  description: 'Rebroid could not start a display session.',
  recovery: 'retry'
}

const subscribeToNothing = () => () => undefined

const subscribeToVisibility = (onChange: () => void) => {
  document.addEventListener('visibilitychange', onChange)
  return () => document.removeEventListener('visibilitychange', onChange)
}

const useDocumentVisible = () =>
  useSyncExternalStore(
    subscribeToVisibility,
    () => document.visibilityState === 'visible',
    () => false
  )

type SessionRecord = { runtime: string; requestAt: number; value: ScrcpySession }

type ViewerSessionRead = {
  session?: { requestAt: number; value: ScrcpySession }
  error: EmbeddedViewerError | null
  /** Whether another read is due after the startup refresh interval. */
  retrying: boolean
}

const failedSessionError = (code: string, requestId: string | undefined): EmbeddedViewerError => {
  if (code === 'forbidden' || code === 'not_found' || code === 'unauthenticated') {
    return { description: 'This display could not be opened with your account.', recovery: 'apps', requestId }
  }
  if (code === 'conflict') {
    return { description: 'The app is not ready for viewing. Check its current status.', recovery: 'app', requestId }
  }
  return { ...sessionUnavailable, requestId }
}

/** Opens a display session, retrying while the runtime is still within its startup window. */
const readViewerSession = async ({
  appId,
  previous,
  deadline,
  startupRetries,
  prewarm
}: {
  appId: string
  previous: ViewerSessionRead | undefined
  deadline: Date | null
  startupRetries: boolean
  prewarm: ViewerStreamRequest
}): Promise<ViewerSessionRead> => {
  const session = previous?.session
  // A retry that comes due after the deadline, for example when a hidden tab resumes, gives up without a request.
  if (previous?.retrying && (!deadline || Date.now() >= deadline.getTime())) {
    return { session, error: sessionUnavailable, retrying: false }
  }
  const canRetryLater = () =>
    startupRetries && deadline !== null && Date.now() + redroidViewerRefreshIntervalMs < deadline.getTime()
  const requestAt = performance.timeOrigin + performance.now()
  try {
    const result = await getScrcpySessionAction(appId, prewarm)
    if (!result.ok) {
      if (result.error.code === 'upstream_unavailable' && canRetryLater()) {
        return { session, error: null, retrying: true }
      }
      const requestId = result.requestId === 'local' ? undefined : result.requestId
      return { session, error: failedSessionError(result.error.code, requestId), retrying: false }
    }
    const value = result.data
    const ready = Boolean(value.displaySession?.viewerPath)
    const retryable =
      value.viewerServiceConfigured &&
      value.viewerError?.code !== 'adb_missing' &&
      value.viewerError?.retryable !== false
    const retrying = !ready && retryable && canRetryLater()
    return { session: { requestAt, value }, error: ready || retrying ? null : sessionUnavailable, retrying }
  } catch {
    return { session, error: sessionUnavailable, retrying: false }
  }
}

/** The page origin; the server render uses a placeholder until hydration. */
const useBrowserBaseUrl = () =>
  useSyncExternalStore(
    subscribeToNothing,
    () => window.location.origin,
    () => 'http://localhost'
  )

const viewerOrientation = (app: AppDefinition): ViewerOrientation => {
  const display = getRedroidDisplayDimensionsFromArgs(app.containerArgs)
  return display.width >= display.height ? 'landscape' : 'portrait'
}

const EmbeddedViewerFallback = ({
  app,
  loadingDescription,
  streamingSettings,
  error,
  onRetry
}: {
  app: AppDefinition
  loadingDescription: string
  streamingSettings?: ReactNode
  error?: EmbeddedViewerError
  onRetry: () => void
}) => {
  const layout = getViewerFrameLayout(app, viewerOrientation(app))
  let action: StateViewAction = { label: 'Try again', onClick: onRetry }
  if (error?.recovery === 'app') action = { label: 'Open app', href: appResourceHref(app.id) }
  if (error?.recovery === 'apps') action = { label: 'Back to devices', href: '/devices' }

  return (
    <div className='flex w-full items-center justify-center'>
      <div
        data-viewer-frame
        role='region'
        aria-label='Android display'
        className={getViewerFrameClassName(false)}
        style={getViewerFrameStyle(layout, false)}
      >
        <div className='flex min-h-0 w-full flex-1 flex-col overflow-auto transform-gpu rounded-overlay bg-surface-panel'>
          {error ? (
            <StateView
              kind='error'
              scope='grid'
              title='Viewer unavailable'
              description={error.description}
              requestId={error.requestId}
              actions={[action]}
              className='my-auto shrink-0'
            />
          ) : (
            <ViewerPlaceholderScreen
              app={app}
              placeholder={{
                title: 'Opening display session…',
                description: loadingDescription,
                toneClassName: 'text-primary',
                Icon: IconLoader2,
                showSpinner: true,
                showProgress: false
              }}
            />
          )}
        </div>
        {streamingSettings ? <ViewerActionBar>{streamingSettings}</ViewerActionBar> : null}
      </div>
    </div>
  )
}

export const DisplayViewerEmbed = ({
  app,
  viewerSettings,
  viewerSettingsHydrated = true,
  canControlViewer,
  canCaptureScreenshot,
  onViewerSettingsChange,
  onStreamMetrics,
  onStreamIssue,
  onFirstFrame,
  streamingSettings,
  canClipboard = false
}: {
  app: AppDefinition
  viewerSettings: ViewerSettings
  viewerSettingsHydrated?: boolean
  canControlViewer: boolean
  canCaptureScreenshot: boolean
  onViewerSettingsChange?: (settings: ViewerSettings) => void
  streamingSettings?: ReactNode
  canClipboard?: boolean
  onStreamMetrics?: (surface: DisplayViewerSurface, metrics: ViewerStreamMetricsV4) => void
  onStreamIssue?: (surfaceId: string, status: ViewerStreamStatus) => void
  onFirstFrame?: (observation?: ViewerFrameObservation, requestAt?: number) => void
}) => {
  const pinnedViewer = usePinnedViewer()
  const queryClient = useQueryClient()
  const mainDisplayPinned = pinnedViewer?.isDesktop === true && pinnedViewer.pinnedAppId === app.id
  const startedAt = app.lastStartedAt?.getTime() ?? null
  const provisionedAt = app.provisioningCompletedAt?.getTime() ?? null
  const runtime = `${app.id}:${app.containerId}:${startedAt}`
  const [restoredSession] = useState(() => pinnedViewer?.getSession(app.id, runtime))
  const baseUrl = useBrowserBaseUrl()
  const documentVisible = useDocumentVisible()
  const [reload, setReload] = useState({ runtime: '', count: 0, keepSession: false })
  const reloadCount = reload.runtime === runtime ? reload.count : 0
  const keepSession = reload.runtime === runtime && reload.keepSession
  const reloadSession = (options: { keepSession: boolean }) =>
    setReload(current => ({
      runtime,
      count: current.runtime === runtime ? current.count + 1 : 1,
      keepSession: options.keepSession
    }))
  const running = app.status === 'running'
  const restored = running && reloadCount === 0 && runtime === restoredSession?.runtime
  const sessionKey = ['application-viewer-session', app.id, runtime, reloadCount] as const
  // A hidden tab defers the first read; startup retries pause while hidden and resume when visible.
  const sessionRead = useQuery({
    queryKey: sessionKey,
    queryFn: () =>
      readViewerSession({
        appId: app.id,
        previous: queryClient.getQueryData<ViewerSessionRead>(sessionKey),
        deadline: getViewerStartupDeadline(startedAt, provisionedAt),
        startupRetries: reloadCount === 0,
        prewarm: viewerStreamRequest(viewerSettings, viewerSettings.soundEnabled)
      }),
    enabled: running && !restored && documentVisible,
    placeholderData: previous => (keepSession ? previous : undefined),
    refetchInterval: query => (query.state.data?.retrying ? redroidViewerRefreshIntervalMs : false),
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    staleTime: Infinity,
    gcTime: 0,
    retry: false
  })
  const readSession = running ? sessionRead.data?.session : undefined
  const currentSession = useMemo<SessionRecord | null>(() => {
    if (restored) return restoredSession ?? null
    return readSession ? { runtime, ...readSession } : null
  }, [readSession, restored, restoredSession, runtime])
  const sessionError = running && !restored ? (sessionRead.data?.error ?? null) : null
  const session = currentSession?.value
  const surfaceRefreshVersion = currentSession?.requestAt ?? 0
  const dockedSession = useMemo(
    () => (currentSession ? { name: app.name, runtime, session: currentSession } : undefined),
    [app.name, currentSession, runtime]
  )

  const mainDisplaySize = useMemo(() => getRedroidDisplayDimensionsFromArgs(app.containerArgs), [app.containerArgs])
  const surfaces = useMemo(
    () =>
      session
        ? buildDisplayViewerSurfaces({
            session,
            baseUrl,
            soundEnabled: viewerSettings.soundEnabled,
            settings: viewerSettings,
            mainDisplaySize,
            controlsEnabled: false
          })
        : [],
    [baseUrl, mainDisplaySize, session, viewerSettings]
  )

  if (
    !viewerSettingsHydrated ||
    sessionError ||
    !session?.viewerServiceConfigured ||
    !session.displaySession?.viewerPath ||
    surfaces.length === 0
  ) {
    let error = sessionError ?? undefined
    if (session && !session.viewerServiceConfigured) {
      error = { description: 'The live display service is not ready.', recovery: 'retry' }
    } else if (session?.viewerError?.code === 'adb_missing') {
      error = { description: 'ADB is unavailable in the managed display service.', recovery: 'retry' }
    }

    return (
      <EmbeddedViewerFallback
        app={app}
        loadingDescription={
          session ? 'Waiting for the display service to be ready.' : 'Connecting to the live display service.'
        }
        streamingSettings={streamingSettings}
        error={error}
        onRetry={() => reloadSession({ keepSession: false })}
      />
    )
  }

  const canControl = canControlViewer && session.displaySession.capabilities.includes('control')
  const pinButton =
    pinnedViewer?.isDesktop && !mainDisplayPinned && surfaces.some(surface => surface.kind === 'main') ? (
      <IconActionButton
        label='Minimize player'
        keyShortcut='i'
        onClick={() => pinnedViewer.minimize(app.id)}
      >
        <IconPictureInPicture className='size-3.5' />
      </IconActionButton>
    ) : null

  return (
    <div className='relative flex h-[var(--app-viewer-height)] min-h-0 w-full flex-col overflow-hidden'>
      {!mainDisplayPinned && (
        <ViewerActivityKeepalive
          applicationId={session.applicationId}
          runtimeKey={session.activityRuntimeKey}
        />
      )}
      <Visible when={!session.viewerTargetConnected}>
        <div className='pointer-events-none absolute left-3 right-3 top-10 z-20 rounded-control border border-warning/(--feedback-border-opacity) bg-warning/10 px-3 py-2 text-xs text-warning backdrop-blur-md'>
          Viewer connection could not be confirmed yet.
        </div>
      </Visible>
      <DisplayViewerProvider
        key={runtime}
        value={{
          applicationId: session.applicationId,
          surfaces,
          surfaceRefreshVersion,
          initialKeyboardCaptureEnabled: viewerSettings.keyboardCaptureEnabled,
          controlsEnabled: true,
          canControl,
          dockedSession,
          canClipboard: canClipboard && session.displaySession.capabilities.includes('clipboard'),
          canCaptureScreenshot: canCaptureScreenshot && session.displaySession.capabilities.includes('screenshot'),
          onSurfacesChanged: () => reloadSession({ keepSession: true }),
          onKeyboardCaptureChange: enabled => {
            onViewerSettingsChange?.({
              ...viewerSettings,
              keyboardCaptureEnabled: enabled
            })
          },
          onStreamMetrics: onStreamMetrics
            ? (surfaceId, metrics) => {
                const surface = surfaces.find(item => item.id === surfaceId)
                if (surface) onStreamMetrics(surface, metrics)
              }
            : undefined,
          onStreamIssue,
          onFirstFrame: observation => {
            if (!currentSession || (observation && observation.connectAt < currentSession.requestAt)) return
            onFirstFrame?.(observation, currentSession.requestAt)
          }
        }}
      >
        <DisplayViewerShell
          className='min-h-0 w-full flex-1 !bg-transparent'
          streamingSettings={
            <>
              {streamingSettings}
              {pinButton}
            </>
          }
          miniPlayerEnabled={!pinnedViewer}
        />
      </DisplayViewerProvider>
    </div>
  )
}
