'use client'
import type { ReactNode } from 'react'
import { AppPageFailure } from '@/features/applications/components/app-page-failure'
import { AppDefinition } from '@/features/applications/domain/app-definition'
import { AppManage } from '@/features/applications/manage/app-manage'
import { AppManageProfiles } from '@/features/applications/manage/app-manage-profiles'
import { AppViewerPowerProvider } from '@/features/applications/viewer/actions/app-viewer-power-action/app-viewer-power-action'
import { useRouteSection } from '@/hooks/use-route-section'
import { appResourcePage, appResourceViews, type AppResourceView } from '@/shared/model/applications/app-resource-links'
import { AppDeviceLayout } from '@/shared/ui/device-page/app-device-layout'
import { DocumentIdentity } from '@/shared/ui/document-identity'
import { AiAgentAvailabilityContext } from './ai-agent-availability'
import { AppNetworkPage } from './app-network-page'
import { AppResourceHome } from './app-resource-home'
import { AppViewerPane } from './app-viewer-pane'
import { AppWorkspaceContent } from './app-workspace-content'
import { ApplicationViewerProvider, useApplicationViewerContext } from './application-viewer-context'
import type { OrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import type { PermissionMap } from '@/shared/permissions/permissions'

/** A device's page around its open section. The section itself comes from the address; the server adds `children` to it. */
export const AppViewerPage = ({
  aiAgentAvailable = false,
  app,
  permissions,
  initialSettings,
  currentOwnerUserId,
  isAdmin,
  children
}: {
  aiAgentAvailable?: boolean
  app?: AppDefinition
  permissions: PermissionMap
  initialSettings: OrchestratorUiSettings
  currentOwnerUserId: string
  isAdmin: boolean
  children: ReactNode
}) => {
  return (
    <AiAgentAvailabilityContext value={aiAgentAvailable}>
      <ApplicationViewerProvider
        app={app}
        currentOwnerUserId={currentOwnerUserId}
        initialSettings={initialSettings}
        isAdmin={isAdmin}
        permissions={permissions}
      >
        <AppTabIdentity />
        <AppViewerPowerProvider>
          <AppViewerPageContent>{children}</AppViewerPageContent>
        </AppViewerPowerProvider>
      </ApplicationViewerProvider>
    </AiAgentAvailabilityContext>
  )
}

/** Follows the context app, so a rename or icon change on this page also changes the tab. */
const AppTabIdentity = () => {
  const { app } = useApplicationViewerContext()
  return app ? (
    <DocumentIdentity
      title={app.name}
      icon={app.icon}
    />
  ) : null
}

const AppViewerPageContent = ({ children }: { children: ReactNode }) => {
  const { app, canAttach } = useApplicationViewerContext()
  const view = useRouteSection(appResourceViews)

  if (!app) {
    return <AppPageFailure />
  }

  return (
    <AppDeviceLayout
      page={appResourcePage(view)}
      view={view}
      app={app}
      liveScreenAvailable={canAttach && app.status === 'running'}
      viewer={<AppViewerPane />}
      contained={view === 'ai-agent'}
    >
      <AppResourceBody view={view}>{children}</AppResourceBody>
    </AppDeviceLayout>
  )
}

const AppResourceBody = ({ view, children }: { view: AppResourceView; children: ReactNode }) => {
  if (view === 'overview' || view === 'activity' || view === 'diagnostics') {
    return <AppResourceHome view={view}>{children}</AppResourceHome>
  }
  return (
    <>
      <AppClientSection view={view} />
      {children}
    </>
  )
}

/** A section that needs nothing from the server beyond the device. */
const AppClientSection = ({ view }: { view: Exclude<AppResourceView, 'overview' | 'activity' | 'diagnostics'> }) => {
  switch (view) {
    case 'configuration':
      return <AppManage />
    case 'network':
      return <AppNetworkPage />
    case 'profiles':
      return <AppManageProfiles />
    default:
      return <AppWorkspaceContent toolId={view} />
  }
}
