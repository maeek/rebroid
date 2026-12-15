import { getRedroidDisplayDimensionsFromArgs } from '@rebroid/core/android/redroid-runtime'
import { getTranslations } from 'next-intl/server'
import { resolveDisplayViewerPageState } from '@/features/applications/viewer/display/display-viewer-page-state'
import { getBaseUrl, type ViewerSearchParams } from '@/features/applications/viewer/display/display-viewer-page-utils'
import { DisplayViewerProvider } from '@/features/applications/viewer/display/display-viewer-shell/display-viewer-context'
import { DisplayViewerShell } from '@/features/applications/viewer/display/display-viewer-shell/display-viewer-shell'
import { ViewerSplash } from '@/features/applications/viewer/display/display-viewer-splash'
import { buildDisplayViewerSurfaces } from '@/features/applications/viewer/display/display-viewer-surfaces'
import { getStoredAppIcon } from '@/server/app-icons/store'
import { DocumentIdentity } from '@/shared/ui/document-identity'
import { ViewerActivityKeepalive, ViewerStartupRefresh } from './viewer-activity-keepalive'

export async function DisplayViewerPage({
  params,
  searchParams
}: {
  params: Promise<{ id: string }>
  searchParams?: Promise<ViewerSearchParams>
}) {
  const { id } = await params
  const resolvedSearchParams = await searchParams
  const t = await getTranslations('viewer.page')
  const state = await resolveDisplayViewerPageState({ t, id, searchParams: resolvedSearchParams })

  if (state.kind === 'startup') {
    return (
      <>
        <ViewerStartupRefresh deadlineAt={state.deadlineAt} />
        <ViewerSplash
          title={state.title}
          description={state.description}
          detail={state.detail}
          loading
        />
      </>
    )
  }

  if (state.kind === 'splash') {
    return (
      <ViewerSplash
        title={state.title}
        description={state.description}
        detail={state.detail}
        appHref={state.appHref}
        retry={state.retry}
        requestId={state.requestId}
      />
    )
  }

  const { app, controlsEnabled, selectedSurfaceId, session, viewerSettings } = state
  const displaySession = session.displaySession
  if (!displaySession) return null

  const [baseUrl, icon] = await Promise.all([getBaseUrl(), getStoredAppIcon(app.id)])
  const mainDisplaySize = getRedroidDisplayDimensionsFromArgs(app.runtime.containerArgs)
  const surfaces = buildDisplayViewerSurfaces({
    session,
    baseUrl,
    soundEnabled: viewerSettings.soundEnabled,
    settings: viewerSettings,
    mainDisplaySize,
    selectedSurfaceId,
    controlsEnabled
  })

  return (
    <main className='relative h-dvh overflow-hidden bg-background'>
      <DocumentIdentity
        title={app.name}
        icon={icon}
      />
      <ViewerActivityKeepalive
        applicationId={session.applicationId}
        runtimeKey={session.activityRuntimeKey}
      />
      <DisplayViewerProvider
        value={{
          applicationId: session.applicationId,
          surfaces,
          initialKeyboardCaptureEnabled: viewerSettings.keyboardCaptureEnabled,
          controlsEnabled,
          canClipboard: displaySession.capabilities.includes('clipboard'),
          canControl: displaySession.capabilities.includes('control'),
          canCaptureScreenshot: displaySession.capabilities.includes('screenshot')
        }}
      >
        <DisplayViewerShell />
      </DisplayViewerProvider>
    </main>
  )
}
