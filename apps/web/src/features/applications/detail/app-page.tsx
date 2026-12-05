'use client'
import type { ReactNode } from 'react'
import { useSearchParams } from 'next/navigation'
import { AppPageFailure } from '@/features/applications/components/app-page-failure'
import { AppDefinition } from '@/features/applications/domain/app-definition'
import { AppManage } from '@/features/applications/manage/app-manage'
import { AppManageProfiles } from '@/features/applications/manage/app-manage-profiles'
import { AppViewerPowerProvider } from '@/features/applications/viewer/actions/app-viewer-power-action/app-viewer-power-action'
import { resolveAppResourceView } from '@/shared/model/applications/app-resource-links'
import { StandardPageSplit } from '@/shared/ui/page/page-layout'
import { ResourceNavigationMotionScope } from '@/shared/ui/resource-navigation-motion-scope'
import { AppDeviceLayout } from './app-device-layout'
import { AppNetworkPage } from './app-network-page'
import { AppResourceBreadcrumbs } from './app-resource-breadcrumbs'
import { AppResourceHome } from './app-resource-home'
import { AppViewerContent } from './app-viewer-content'
import { AppViewerPane } from './app-viewer-pane'
import { AppWorkspaceContent } from './app-workspace-content'
import { ApplicationViewerProvider, useApplicationViewerContext } from './application-viewer-context'
import type { InspectedContainerCommand } from '@/features/applications/manage/app-manage-technical-details'
import type { OrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import type { PermissionMap } from '@/shared/permissions/permissions'

export const AppViewerPage = ({
  app,
  permissions,
  initialSettings,
  currentOwnerUserId,
  isAdmin,
  viewMode = 'workspace',
  activity,
  inspectedCommand
}: {
  app?: AppDefinition
  permissions: PermissionMap
  initialSettings: OrchestratorUiSettings
  currentOwnerUserId: string
  isAdmin: boolean
  viewMode?: 'workspace' | 'details'
  activity?: ReactNode
  inspectedCommand?: InspectedContainerCommand | null
}) => {
  return (
    <ApplicationViewerProvider
      app={app}
      currentOwnerUserId={currentOwnerUserId}
      initialSettings={initialSettings}
      isAdmin={isAdmin}
      permissions={permissions}
    >
      <ResourceNavigationMotionScope key={app?.id}>
        <AppViewerPowerProvider>
          <AppViewerPageContent
            viewMode={viewMode}
            activity={activity}
            inspectedCommand={inspectedCommand}
          />
        </AppViewerPowerProvider>
      </ResourceNavigationMotionScope>
    </ApplicationViewerProvider>
  )
}

const AppViewerPageContent = ({
  viewMode = 'workspace',
  activity,
  inspectedCommand
}: {
  viewMode?: 'workspace' | 'details'
  activity?: ReactNode
  inspectedCommand?: InspectedContainerCommand | null
}) => {
  const { app, canAttach } = useApplicationViewerContext()
  const search = useSearchParams()
  const view = resolveAppResourceView(search.get('view'))
  const isDetailsView = viewMode === 'details'

  if (!app) {
    return <AppPageFailure />
  }

  if (!isDetailsView) {
    return (
      <AppDeviceLayout
        view={view}
        appName={app.name}
        liveScreenAvailable={canAttach && app.status === 'running'}
        breadcrumbs={<AppResourceBreadcrumbs appName={app.name} />}
        viewer={<AppViewerPane placement='top' />}
        contained={view === 'ai-agent'}
      >
        <AppResourceBody
          view={view}
          activity={activity}
          inspectedCommand={inspectedCommand}
        />
      </AppDeviceLayout>
    )
  }

  return (
    <StandardPageSplit className='h-auto items-start'>
      <AppViewerContent />
      <AppViewerPane />
    </StandardPageSplit>
  )
}

const AppResourceBody = ({
  view,
  activity,
  inspectedCommand
}: {
  view: ReturnType<typeof resolveAppResourceView>
  activity?: ReactNode
  inspectedCommand?: InspectedContainerCommand | null
}) => {
  switch (view) {
    case 'configuration':
      return <AppManage />
    case 'network':
      return <AppNetworkPage />
    case 'profiles':
      return <AppManageProfiles />
    case 'ai-agent':
    case 'workflows':
    case 'files':
      return <AppWorkspaceContent toolId={view} />
    default:
      return (
        <AppResourceHome
          view={view}
          activity={activity}
          inspectedCommand={inspectedCommand}
        />
      )
  }
}
