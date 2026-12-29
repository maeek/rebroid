import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { AppViewerActions } from '@/features/applications/viewer/actions/app-viewer-actions'
import { AppViewerHeading } from '@/features/applications/viewer/components/heading'
import { RuntimeToolsPanel } from '@/features/applications/viewer/tools/runtime-tools-panel/runtime-tools-panel'
import { hasPermission } from '@/shared/permissions/permissions'
import { AppResourceLayout } from '@/shared/ui/device-page/app-resource-layout'
import { AppResourceNavigation } from './app-resource-navigation'
import { useApplicationViewerApp } from './application-viewer-context'
import { useRenameApp } from './use-rename-app'
import type { RuntimeToolId } from '@/features/applications/viewer/tools/runtime-tools-panel/runtime-tool-definitions'

export const AppWorkspaceContent = ({ toolId }: { toolId: RuntimeToolId }) => {
  return (
    <AppWorkspaceLayout toolId={toolId}>
      <RuntimeToolsPanel toolId={toolId} />
    </AppWorkspaceLayout>
  )
}

export const AppWorkspaceLayout = ({ toolId, children }: { toolId: RuntimeToolId; children: ReactNode }) => {
  const t = useTranslations('applications.detail.workspace')
  const { app, permissions, isForeignOwnedApp, canViewAuditActivity } = useApplicationViewerApp()
  const rename = useRenameApp()
  return (
    <AppResourceLayout
      workspace={toolId === 'ai-agent'}
      heading={
        <AppViewerHeading
          app={app}
          onRename={rename}
          showStatusBadge
        >
          <AppViewerActions />
        </AppViewerHeading>
      }
      navigation={
        <AppResourceNavigation
          appId={app.id}
          active={toolId}
          permissions={permissions}
          isForeignOwnedApp={isForeignOwnedApp}
          canViewAuditActivity={canViewAuditActivity}
        />
      }
      status={null}
    >
      {isForeignOwnedApp ? (
        <Notice
          title={t('privateTitle')}
          description={
            hasPermission(permissions, 'applications:create')
              ? t('privateCopyDescription')
              : t('privateOwnerDescription')
          }
        />
      ) : (
        children
      )}
    </AppResourceLayout>
  )
}
