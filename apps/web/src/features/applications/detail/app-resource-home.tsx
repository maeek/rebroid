'use client'

import type { ReactNode } from 'react'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { editorSectionClassName } from '@/components/ui/surface'
import { AppManageTechnicalDetails } from '@/features/applications/manage/app-manage-technical-details'
import { AppViewerActions } from '@/features/applications/viewer/actions/app-viewer-actions'
import { AppViewerHeading } from '@/features/applications/viewer/components/heading'
import { AppStartupTimings } from '@/features/applications/viewer/diagnostics/app-startup-timings'
import { AppLogsContent } from '@/features/applications/viewer/logs/app-logs-content'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { outboundAccessLabel } from '@/shared/model/network/outbound-policy'
import { hasPermission } from '@/shared/permissions/permissions'
import { DetailFields } from '@/shared/ui/detail-fields'
import { ResourceLink } from '@/shared/ui/resource-link'
import { AppResourceLayout, AppResourceOverviewLayout } from './app-resource-layout'
import { AppResourceNavigation } from './app-resource-navigation'
import { AppViewerStatusSection } from './app-viewer-status-section'
import { useApplicationViewerApp } from './application-viewer-context'
import type { AppDefinition } from '@/features/applications/domain/app-definition'
import type { InspectedContainerCommand } from '@/features/applications/manage/app-manage-technical-details'

export const AppResourceHome = ({
  view,
  activity,
  inspectedCommand
}: {
  view: 'overview' | 'activity' | 'diagnostics'
  activity?: ReactNode
  inspectedCommand?: InspectedContainerCommand | null
}) => {
  const {
    app,
    permissions,
    isForeignOwnedApp,
    canViewInfrastructure,
    canViewAuditActivity,
    startupFirstFrameAt,
    viewerStartup
  } = useApplicationViewerApp()
  const canViewLogs = !isForeignOwnedApp && hasPermission(permissions, 'applications:view-logs')
  const canViewDetails = hasPermission(permissions, 'applications:view-backend-details')
  const { isFeatureEnabled } = useFeatureFlags()
  const canConfigureEgress =
    isFeatureEnabled('feature.firewall') && hasPermission(permissions, 'applications:configure-egress')
  const canDiagnose = canViewLogs || canViewDetails

  return (
    <AppResourceLayout
      heading={
        <AppViewerHeading
          app={app}
          showStatusBadge
        >
          <AppViewerActions mode='resource' />
        </AppViewerHeading>
      }
      navigation={
        <AppResourceNavigation
          appId={app.id}
          active={view}
          permissions={permissions}
          isForeignOwnedApp={isForeignOwnedApp}
          canViewAuditActivity={canViewAuditActivity}
        />
      }
      status={
        <AppViewerStatusSection
          app={app}
          canDiagnose={canDiagnose && view !== 'diagnostics'}
          showErrorDetails={canViewDetails}
        />
      }
    >
      {isForeignOwnedApp ? (
        <Notice
          title='Administrator view'
          description={`Owned by ${app.ownerDisplayName ?? app.ownerUserId ?? 'another user'}. Runtime interaction is restricted.`}
        />
      ) : null}
      {view === 'overview' ? (
        <AppResourceOverviewLayout
          summary={
            <AppConfigurationSummary
              app={app}
              canBrowseApks={
                !isForeignOwnedApp &&
                (hasPermission(permissions, 'applications:create') ||
                  hasPermission(permissions, 'applications:update-apk'))
              }
              canReviewApks={hasPermission(permissions, 'apks:review')}
              canViewInfrastructure={canViewInfrastructure}
              canConfigureEgress={canConfigureEgress}
            />
          }
        />
      ) : null}
      {view === 'activity'
        ? (activity ?? (
            <Notice
              title='Activity unavailable'
              description='Audit activity is available to platform administrators.'
            />
          ))
        : null}
      {view === 'diagnostics' ? (
        <div className='grid min-w-0 gap-6'>
          {canViewDetails ? (
            <AppManageTechnicalDetails
              app={app}
              canViewInfrastructure={canViewInfrastructure}
              inspectedCommand={inspectedCommand}
            />
          ) : null}
          {canViewLogs ? (
            <Section
              surface='plain'
              title='Application logs'
              className={editorSectionClassName}
              description='Inspect startup output and Android logs.'
            >
              <AppLogsContent app={app} />
            </Section>
          ) : null}
          {canViewLogs ? (
            <AppStartupTimings
              app={app}
              firstFrameAt={startupFirstFrameAt}
              viewerStartup={viewerStartup}
            />
          ) : null}
          {!canDiagnose ? (
            <Notice
              tone='warning'
              title='Diagnostics unavailable'
              description='You do not have permission to inspect this app.'
            />
          ) : null}
        </div>
      ) : null}
    </AppResourceLayout>
  )
}

export const AppConfigurationSummary = ({
  app,
  canBrowseApks = false,
  canReviewApks = false,
  canViewInfrastructure = false,
  canConfigureEgress = false,
  loading = false
}: {
  app?: AppDefinition
  canBrowseApks?: boolean
  canReviewApks?: boolean
  canViewInfrastructure?: boolean
  canConfigureEgress?: boolean
  loading?: boolean
}) => (
  <Section
    surface='plain'
    title='Configuration summary'
    className={editorSectionClassName}
  >
    <DetailFields
      loading={loading}
      fields={[
        { label: 'Name', value: app?.name },
        {
          label: 'APK',
          value:
            app?.uploadedApkId && app.apkOriginalName ? (
              <span className='grid justify-items-start gap-1'>
                {canBrowseApks ? (
                  <ResourceLink href={`/apks?apk=${encodeURIComponent(app.uploadedApkId)}`}>
                    {app.apkOriginalName}
                  </ResourceLink>
                ) : (
                  app.apkOriginalName
                )}
                {canReviewApks && (
                  <ResourceLink href={`/admin/apk-review?app=${encodeURIComponent(app.id)}`}>Review APK</ResourceLink>
                )}
              </span>
            ) : (
              (app?.apkOriginalName ?? 'No APK configured')
            )
        },
        {
          label: 'Runtime image',
          value:
            canViewInfrastructure && app?.containerImage ? (
              <ResourceLink href={`/runtime/images/${encodeURIComponent(app?.containerImage)}`}>
                {app?.containerImage}
              </ResourceLink>
            ) : (
              app?.containerImage
            )
        },
        { label: 'Profile', value: `${app?.profileName ?? 'default'} · ${app?.profileMode}` },
        {
          label: 'Memory limit',
          value: app?.memoryLimitMb === null ? 'Runtime default' : `${app?.memoryLimitMb} MB`
        },
        {
          label: 'CPU limit',
          value: app?.cpuLimitCpus === null ? 'Runtime default' : `${app?.cpuLimitCpus} cores`
        },
        {
          label: 'Outbound access',
          value:
            app &&
            (canConfigureEgress ? (
              <ResourceLink href={appResourceHref(app.id, 'network')}>
                {outboundAccessLabel(app.networkPolicyEnabled)}
              </ResourceLink>
            ) : (
              outboundAccessLabel(app.networkPolicyEnabled)
            ))
        }
      ]}
    />
  </Section>
)
