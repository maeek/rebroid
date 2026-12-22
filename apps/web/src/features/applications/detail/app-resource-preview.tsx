'use client'

import { useMemo, useState, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useSearchParams } from 'next/navigation'
import { EgressRouteApiProvider } from '@/features/applications/components/egress-route/egress-route-api'
import {
  egressRoutePreviewApi,
  previewEgressRoute
} from '@/features/applications/components/egress-route/egress-route-preview-api'
import { AppManage } from '@/features/applications/manage/app-manage'
import { AppViewerPowerProvider } from '@/features/applications/viewer/actions/app-viewer-power-action/app-viewer-power-action'
import { DisplayViewerProvider } from '@/features/applications/viewer/display/display-viewer-shell/display-viewer-context'
import { DisplayViewerShell } from '@/features/applications/viewer/display/display-viewer-shell/display-viewer-shell'
import { viewerSettingsFromDefaults } from '@/features/applications/viewer/settings/viewer-settings'
import { AiAgentPreview } from '@/features/applications/viewer/tools/runtime-tools-panel/ai-agent/ai-agent-preview'
import { DownloadsToolsSection } from '@/features/applications/viewer/tools/runtime-tools-panel/files/downloads-tools-section'
import { RuntimeToolPanelLayout } from '@/features/applications/viewer/tools/runtime-tools-panel/runtime-tool-panel-layout'
import { pollingQueryKey } from '@/hooks/use-polling-query'
import { appResourcePage } from '@/shared/model/applications/app-resource-links'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { defaultOrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import { fullPermissions } from '@/shared/permissions/permissions'
import { AppDeviceLayout } from '@/shared/ui/device-page/app-device-layout'
import { ResourceNavigationMotionScope } from '@/shared/ui/resource-navigation-motion-scope'
import { AppNetworkPage } from './app-network-page'
import { AppResourceHome, AppTechnicalDetails } from './app-resource-home'
import { appResourcePreviewFeatures, dockedViewerPreviewFeatures, previewApp } from './app-resource-preview-data'
import { AppViewerPane } from './app-viewer-pane'
import { AppWorkspaceContent, AppWorkspaceLayout } from './app-workspace-content'
import { ApplicationViewerContext } from './application-viewer-context'
import type { AppDefinition } from '@/features/applications/domain/app-definition'
import type { DisplayViewerProviderValue } from '@/features/applications/viewer/display/display-viewer-shell/display-viewer-context'

// Previews run without a session, so they must not call the image Server Action.
const loadPreviewRuntimeImages = () => Promise.resolve([])

// Previews run without a session, so gateway reads and route changes are answered locally.
const previewEgressRouteApi = egressRoutePreviewApi()

/** `?egress=` puts the device on a gateway: `routed`, `unreachable`, or `no-permission` for someone who may not change it. */
const previewEgressState = (egress: string | null) => {
  if (egress === 'unreachable') return { route: previewEgressRoute('tunnel-down'), permissions: fullPermissions }
  if (egress === 'routed') return { route: previewEgressRoute(), permissions: fullPermissions }
  if (egress === 'no-permission')
    return {
      route: previewEgressRoute(),
      permissions: { ...fullPermissions, 'applications:use-egress-gateways': false }
    }
  return { route: null, permissions: fullPermissions }
}

const previewDisplay: DisplayViewerProviderValue = {
  canClipboard: true,
  applicationId: previewApp.id,
  canCaptureScreenshot: false,
  canControl: false,
  controlsEnabled: false,
  initialKeyboardCaptureEnabled: false,
  surfaces: [
    {
      id: 'preview-display',
      surfaceId: 'preview-display',
      sessionId: 'preview-session',
      kind: 'main',
      name: 'Main display',
      src: '/preview-display-frame',
      popoutUrl: '/preview-display-frame',
      displaySize: { width: 1280, height: 720 }
    }
  ]
}

const dockedPreviewDisplay: DisplayViewerProviderValue = {
  ...previewDisplay,
  canControl: true,
  controlsEnabled: true,
  surfaces: [{ ...previewDisplay.surfaces[0], displaySize: { width: 1080, height: 2340 } }],
  dockedSession: {
    name: previewApp.name,
    runtime: 'preview-runtime',
    session: {
      requestAt: 0,
      value: {
        applicationId: previewApp.id,
        player: 'webcodecs',
        viewerServiceConfigured: true,
        viewerTargetConnected: true,
        viewerMessage: null,
        viewerError: null,
        displaySession: null
      }
    }
  }
}

const dockedPreviewSurfaces = (virtualDisplay: string | null): DisplayViewerProviderValue['surfaces'] => {
  if (virtualDisplay !== 'portrait' && virtualDisplay !== 'landscape') return dockedPreviewDisplay.surfaces

  return [
    ...dockedPreviewDisplay.surfaces,
    {
      id: 'preview-virtual-display',
      surfaceId: 'preview-virtual-display',
      sessionId: 'preview-virtual-session',
      kind: 'virtual',
      name: 'Virtual display',
      src: '/preview-display-frame?virtual',
      popoutUrl: '/preview-display-frame?virtual',
      displaySize: virtualDisplay === 'portrait' ? { width: 1080, height: 2340 } : { width: 1920, height: 1080 }
    }
  ]
}

const PreviewWorkspaceContent = ({
  showAgent,
  selected,
  view,
  activity
}: {
  showAgent: boolean
  selected: string | null
  view: 'activity' | 'diagnostics' | 'overview'
  activity?: ReactNode
}) => {
  if (showAgent) {
    return (
      <AppWorkspaceLayout toolId='ai-agent'>
        <RuntimeToolPanelLayout toolId='ai-agent'>
          <AiAgentPreview />
        </RuntimeToolPanelLayout>
      </AppWorkspaceLayout>
    )
  }
  if (selected === 'configuration') return <AppManage loadRuntimeImages={loadPreviewRuntimeImages} />
  if (selected === 'network') return <AppNetworkPage />
  if (selected === 'workflows') return <AppWorkspaceContent toolId='workflows' />
  if (selected === 'files') {
    return (
      <AppWorkspaceLayout toolId='files'>
        <RuntimeToolPanelLayout toolId='files'>
          <DownloadsToolsSection
            app={{ ...previewApp, status: 'running', running: true }}
            permissions={fullPermissions}
          />
        </RuntimeToolPanelLayout>
      </AppWorkspaceLayout>
    )
  }
  return <AppResourceHome view={view}>{view === 'activity' ? activity : <AppTechnicalDetails />}</AppResourceHome>
}

type AppResourcePreviewProps = { activity?: ReactNode; agent?: boolean; docked?: boolean }

export const AppResourcePreview = (props: AppResourcePreviewProps) => (
  <FeatureFlagsProvider manifest={props.docked ? dockedViewerPreviewFeatures : appResourcePreviewFeatures}>
    <ResourceNavigationMotionScope>
      <AppResourcePreviewContent {...props} />
    </ResourceNavigationMotionScope>
  </FeatureFlagsProvider>
)

/** Static context keeps the gated visual fixture free of authenticated background requests. */
const AppResourcePreviewContent = ({ activity, agent = false, docked = false }: AppResourcePreviewProps) => {
  const [queryClient] = useState(() => {
    const client = new QueryClient({
      defaultOptions: { queries: { staleTime: Infinity, refetchOnWindowFocus: false } }
    })
    for (const source of ['orchestrator', 'container', 'adb']) {
      client.setQueryData(pollingQueryKey(['applications', previewApp.id, 'logs', source]), {
        source,
        collectedAt: '2026-11-07T10:00:00Z',
        output: ''
      })
    }
    return client
  })
  const search = useSearchParams()
  const [egress] = useState(() => previewEgressState(search.get('egress')))
  const [app, setApp] = useState<AppDefinition | undefined>(() => ({
    ...previewApp,
    name: search.get('app-name') ?? previewApp.name,
    egressRoute: egress.route
  }))
  const [viewerSettings, setViewerSettings] = useState(() => viewerSettingsFromDefaults(defaultOrchestratorUiSettings))
  const selected = search.get('view')
  const virtualDisplay = search.get('virtual-display')
  const viewer = useMemo(
    () => (docked ? { ...dockedPreviewDisplay, surfaces: dockedPreviewSurfaces(virtualDisplay) } : previewDisplay),
    [docked, virtualDisplay]
  )
  const previewLiveViewer = docked || search.get('viewer') === 'preview'
  const view = selected === 'activity' || selected === 'diagnostics' ? selected : 'overview'
  const showAgent = agent && (selected === null || selected === 'ai-agent')
  const workspaceView =
    selected === 'configuration' || selected === 'files' || selected === 'workflows' || selected === 'network'
      ? selected
      : view
  const layoutView = showAgent ? 'ai-agent' : workspaceView
  const Container = docked ? 'div' : 'main'
  const mainClassName = agent
    ? 'main-layout min-h-screen bg-background pt-(--console-top-inset) lg:pl-72'
    : 'min-h-screen bg-background pt-(--console-top-inset)'
  return (
    <QueryClientProvider client={queryClient}>
      <EgressRouteApiProvider value={previewEgressRouteApi}>
        <ApplicationViewerContext.Provider
          value={{
            app,
            setApp,
            permissions: egress.permissions,
            initialSettings: defaultOrchestratorUiSettings,
            isForeignOwnedApp: false,
            canAttach: true,
            canCaptureScreenshot: true,
            canControlViewer: true,
            canViewInfrastructure: true,
            canViewAuditActivity: true,
            canStartCurrentApp: true,
            viewerSettings,
            setViewerSettings
          }}
        >
          <AppViewerPowerProvider>
            <Container
              tabIndex={docked ? undefined : -1}
              className={docked ? undefined : mainClassName}
            >
              <AppDeviceLayout
                page={appResourcePage(layoutView)}
                view={layoutView}
                app={app}
                liveScreenAvailable={previewLiveViewer || app?.status === 'running'}
                viewer={
                  previewLiveViewer ? (
                    <DisplayViewerProvider value={viewer}>
                      <DisplayViewerShell
                        className='h-[var(--app-viewer-height)]'
                        miniPlayerEnabled={!docked}
                      />
                    </DisplayViewerProvider>
                  ) : (
                    <AppViewerPane />
                  )
                }
                contained={showAgent}
              >
                <PreviewWorkspaceContent
                  showAgent={showAgent}
                  selected={selected}
                  view={view}
                  activity={activity}
                />
              </AppDeviceLayout>
            </Container>
          </AppViewerPowerProvider>
        </ApplicationViewerContext.Provider>
      </EgressRouteApiProvider>
    </QueryClientProvider>
  )
}
