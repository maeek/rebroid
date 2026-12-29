'use client'

import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Notice } from '@/components/ui/notice'
import { AppManageNetworkPolicySettings } from '@/features/applications/manage/app-manage-network-policy-settings'
import { mergeAppConfiguration } from '@/features/applications/manage/use-app-manage-draft'
import { AppViewerActions } from '@/features/applications/viewer/actions/app-viewer-actions'
import { AppViewerHeading } from '@/features/applications/viewer/components/heading'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { mayUseEgressGateways, showsEgressRoute } from '@/shared/permissions/network'
import { hasPermission } from '@/shared/permissions/permissions'
import { AppResourceLayout } from '@/shared/ui/device-page/app-resource-layout'
import { EditorPage } from '@/shared/ui/page/editor-page'
import { AppResourceNavigation } from './app-resource-navigation'
import { useApplicationViewerApp } from './application-viewer-context'
import { useRenameApp } from './use-rename-app'

export const AppNetworkPage = () => {
  const { app, permissions, isForeignOwnedApp, canViewAuditActivity, canViewInfrastructure, setApp } =
    useApplicationViewerApp()
  const rename = useRenameApp()
  const t = useTranslations('applications.detail')
  const { isFeatureEnabled, isLoading, manifest } = useFeatureFlags()
  const firewallEnabled = isFeatureEnabled('feature.firewall')
  const canConfigureEgress = hasPermission(permissions, 'applications:configure-egress')
  let unavailableDescription = t('network.firewallOff')
  if (!canConfigureEgress) unavailableDescription = t('network.noPermission')
  else if (!manifest) unavailableDescription = t('network.availabilityUnknown')

  let settings = (
    <Notice
      title={t('network.unavailableTitle')}
      description={unavailableDescription}
    />
  )
  if (canConfigureEgress) {
    if (isLoading) settings = <Notice loading />
    else if (firewallEnabled) {
      settings = (
        <AppManageNetworkPolicySettings
          key={app.id}
          app={app}
          canUseInternet={hasPermission(permissions, 'applications:use-internet')}
          egressRoute={
            showsEgressRoute(isFeatureEnabled, app)
              ? { editable: mayUseEgressGateways(permissions), canManageGateways: canViewInfrastructure }
              : undefined
          }
          onUpdated={next => setApp(current => mergeAppConfiguration(next, current))}
        />
      )
    }
  }

  return (
    <EditorPage>
      <AppResourceLayout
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
            active='network'
            permissions={permissions}
            isForeignOwnedApp={isForeignOwnedApp}
            canViewAuditActivity={canViewAuditActivity}
          />
        }
        status={
          isForeignOwnedApp ? (
            <div className='pt-6'>
              <Badge variant='outline'>
                {t('owner.label', { owner: app.ownerDisplayName ?? app.ownerUserId ?? t('owner.unknown') })}
              </Badge>
            </div>
          ) : null
        }
      >
        {settings}
      </AppResourceLayout>
    </EditorPage>
  )
}
