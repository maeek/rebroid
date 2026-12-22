import { unstable_rethrow } from 'next/navigation'
import {
  checkDisplaySidecarTarget,
  describeViewerIssue,
  isLikelyRedroidImage,
  viewerSettingsFromSearchParams,
  type ViewerSearchParams
} from '@/features/applications/viewer/display/display-viewer-page-utils'
import { getViewerStartupDeadline } from '@/features/applications/viewer/display/display-viewer-startup'
import { viewerStreamRequest } from '@/features/applications/viewer/display/display-viewer-url'
import { PublicActionError } from '@/server/errors/public-action-error'
import { loadViewerPageApplication } from '@/server/orchestrator/applications/viewer-grant-access'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import type { ViewerTranslator } from '@/features/applications/viewer/viewer-translator'
import type { AndroidApplication, ScrcpySession } from '@/shared/contracts/application'
import type { Route } from 'next'

type ViewerSplashState = {
  kind: 'splash'
  title: string
  description: string
  detail?: string
  appHref?: Route
  retry?: boolean
  requestId?: string
}

type ViewerStartupState = {
  kind: 'startup'
  title: string
  description: string
  detail: string
  deadlineAt: string
}

type ViewerReadyState = {
  kind: 'ready'
  app: AndroidApplication
  controlsEnabled: boolean
  selectedSurfaceId?: string
  session: ScrcpySession
  viewerSettings: ReturnType<typeof viewerSettingsFromSearchParams>
}

type DisplayViewerPageState = ViewerSplashState | ViewerStartupState | ViewerReadyState

const viewerUnavailable = (state: Omit<ViewerSplashState, 'kind'>): ViewerSplashState => ({
  kind: 'splash',
  ...state
})

type PageTranslator = ViewerTranslator<'viewer.page'>

const appUnavailable = (t: PageTranslator) =>
  viewerUnavailable({ title: t('appUnavailable'), description: t('appUnavailableDescription') })

const lookupIsUnavailableToUser = (error: unknown) =>
  (error instanceof PublicActionError && (error.code === 'not_found' || error.code === 'forbidden')) ||
  (error instanceof OrchestratorRequestError && (error.status === 404 || error.status === 403))

const requestReference = (error: unknown) =>
  error instanceof OrchestratorRequestError && error.requestId !== 'unknown' ? error.requestId : undefined

const pendingStartupState = (
  t: PageTranslator,
  startupDeadline: Date | null,
  description: string
): ViewerStartupState | null => {
  if (!startupDeadline || Date.now() >= startupDeadline.getTime()) {
    return null
  }

  return {
    kind: 'startup',
    title: t('starting'),
    description,
    detail: t('retrying'),
    deadlineAt: startupDeadline.toISOString()
  }
}

const isRetryableSessionError = (error: unknown) =>
  (error instanceof PublicActionError && error.code === 'upstream_unavailable') ||
  (error instanceof OrchestratorRequestError && [502, 503, 504].includes(error.status))

/** What the viewer page shows; `t` is the `viewer.page` translator for the splash copy. */
export const resolveDisplayViewerPageState = async ({
  t,
  id,
  searchParams
}: {
  t: PageTranslator
  id: string
  searchParams?: ViewerSearchParams
}): Promise<DisplayViewerPageState> => {
  const viewerSettings = viewerSettingsFromSearchParams(searchParams)
  const controlsEnabled = searchParams?.controls === '1'
  const selectedSurfaceId = searchParams?.surfaceId

  let opening: Awaited<ReturnType<typeof loadViewerPageApplication>>
  try {
    opening = await loadViewerPageApplication(id)
  } catch (error) {
    unstable_rethrow(error)
    if (lookupIsUnavailableToUser(error)) return appUnavailable(t)
    return viewerUnavailable({
      title: t('loadFailed'),
      description: t('loadFailedDescription'),
      retry: true,
      requestId: requestReference(error)
    })
  }
  const { app } = opening
  const appHref = appResourceHref(app.id)
  if (opening.isForeignOwnedApp) {
    return viewerUnavailable({
      title: t('adminView'),
      description: t('adminViewDescription'),
      appHref
    })
  }
  if (app.status.currentStatus !== 'running') {
    const stopped = app.status.currentStatus === 'stopped'
    return viewerUnavailable({
      title: stopped ? t('stopped') : t('notRunning'),
      description: stopped ? t('stoppedDescription') : t('notRunningDescription'),
      appHref
    })
  }
  const startupDeadline = isLikelyRedroidImage(app.runtime.image)
    ? getViewerStartupDeadline(app.status.lastStartedAt, app.status.provisioningCompletedAt)
    : null

  let session: ScrcpySession
  try {
    session = await opening.openSession(
      searchParams?.run,
      viewerStreamRequest(viewerSettings, viewerSettings.soundEnabled)
    )
  } catch (error) {
    unstable_rethrow(error)
    if (error instanceof PublicActionError && error.code === 'forbidden') {
      return viewerUnavailable({
        title: t('accessUnavailable'),
        description: t('accessUnavailableDescription'),
        appHref
      })
    }
    if (lookupIsUnavailableToUser(error)) return appUnavailable(t)
    if (error instanceof OrchestratorRequestError && error.status === 409) {
      if (searchParams?.run)
        return viewerUnavailable({
          title: t('shortcutUnavailable'),
          description: t('shortcutUnavailableDescription'),
          appHref
        })
      return viewerUnavailable({
        title: t('notReady'),
        description: t('notReadyDescription'),
        appHref
      })
    }
    const pending = isRetryableSessionError(error)
      ? pendingStartupState(t, startupDeadline, t('connectionPending'))
      : null
    return (
      pending ??
      viewerUnavailable({
        title: t('openFailed'),
        description: t('openFailedDescription'),
        appHref,
        retry: true,
        requestId: requestReference(error)
      })
    )
  }

  if (!session.viewerServiceConfigured) {
    return viewerUnavailable({
      title: t('displayServiceUnavailable'),
      description: t('displayServiceNotReady'),
      appHref,
      retry: true
    })
  }

  // A display session exists only for a connected target, so these issues apply before one is created.
  const viewerIssue = session.viewerTargetConnected
    ? null
    : describeViewerIssue({ t, viewerError: session.viewerError, startupDeadline })

  if (viewerIssue?.kind === 'pending') {
    return {
      kind: 'startup',
      title: viewerIssue.title,
      description: viewerIssue.description,
      detail: viewerIssue.detail,
      deadlineAt: viewerIssue.deadlineAt
    }
  }

  if (viewerIssue?.kind === 'fatal') {
    return viewerUnavailable({
      title: viewerIssue.title,
      description: viewerIssue.description,
      detail: viewerIssue.detail,
      appHref,
      retry: true
    })
  }

  if (!(await checkDisplaySidecarTarget())) {
    return viewerUnavailable({
      title: t('transportUnavailable'),
      description: t('transportUnavailableDescription'),
      appHref,
      retry: true
    })
  }

  if (!session.displaySession?.viewerPath) {
    return (
      pendingStartupState(t, startupDeadline, t('sessionPending')) ??
      viewerUnavailable({
        title: t('sessionUnavailable'),
        description: t('sessionUnavailableDescription'),
        appHref,
        retry: true
      })
    )
  }

  return {
    kind: 'ready',
    app,
    controlsEnabled,
    selectedSurfaceId,
    session,
    viewerSettings
  }
}
