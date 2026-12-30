'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { Section } from '@/components/ui/section'
import { editorSectionClassName } from '@/components/ui/surface'
import { EgressRouteValue } from '@/features/applications/components/egress-route/egress-route-value'
import { appOutboundAccessMode } from '@/features/applications/domain/app-outbound-access'
import { AppManageTechnicalDetails } from '@/features/applications/manage/app-manage-technical-details'
import { AppViewerActions } from '@/features/applications/viewer/actions/app-viewer-actions'
import { AppViewerHeading } from '@/features/applications/viewer/components/heading'
import { AppResourceUsage } from '@/features/applications/viewer/diagnostics/app-resource-usage'
import { AppStartupTimings } from '@/features/applications/viewer/diagnostics/app-startup-timings'
import { AppLogsContent } from '@/features/applications/viewer/logs/app-logs-content'
import { useFormatters } from '@/lib/use-formatters'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { localDockerHostId } from '@/shared/model/platform/docker-host'
import { pagePath, withQuery } from '@/shared/navigation/path'
import { canBrowseApks, resolveAppDiagnosticsAccess } from '@/shared/permissions/applications'
import { canConfigureEgress, showsEgressRoute } from '@/shared/permissions/network'
import { hasPermission } from '@/shared/permissions/permissions'
import { DetailFields } from '@/shared/ui/detail-fields'
import { AppResourceLayout, AppResourceOverviewLayout } from '@/shared/ui/device-page/app-resource-layout'
import { ResourceLink } from '@/shared/ui/resource-link'
import { AppResourceNavigation } from './app-resource-navigation'
import { AppViewerStatusSection } from './app-viewer-status-section'
import { useApplicationViewerApp } from './application-viewer-context'
import { useRenameApp } from './use-rename-app'
import type { AppDefinition } from '@/features/applications/domain/app-definition'
import type { InspectedContainerCommand } from '@/features/applications/manage/app-manage-technical-details'

export const AppResourceHome = ({
  view,
  children
}: {
  view: 'overview' | 'activity' | 'diagnostics'
  /** What the server adds: the activity table, or the technical details among the diagnostics. */
  children?: ReactNode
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
  const rename = useRenameApp()
  const t = useTranslations('applications.detail.home')
  const { canViewLogs, canViewDetails, canDiagnose } = resolveAppDiagnosticsAccess(permissions, isForeignOwnedApp)
  const { isFeatureEnabled } = useFeatureFlags()

  return (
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
        />
      }
    >
      {isForeignOwnedApp ? (
        <Notice
          title={t('adminViewTitle')}
          description={t('adminViewDescription', {
            owner: app.ownerDisplayName ?? app.ownerUserId ?? t('anotherUser')
          })}
        />
      ) : null}
      {view === 'overview' ? (
        <AppResourceOverviewLayout
          summary={
            <AppConfigurationSummary
              app={app}
              canBrowseApks={!isForeignOwnedApp && canBrowseApks(permissions)}
              canReviewApks={hasPermission(permissions, 'apks:review')}
              canViewInfrastructure={canViewInfrastructure}
              canConfigureEgress={canConfigureEgress(permissions, isFeatureEnabled)}
              showEgressRoute={showsEgressRoute(isFeatureEnabled, app)}
            />
          }
        />
      ) : null}
      {view === 'activity' ? children : null}
      {view === 'diagnostics' ? (
        <div className='grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6'>
          {canViewDetails ? <AppResourceUsage app={app} /> : null}
          {canViewLogs ? (
            <AppStartupTimings
              app={app}
              firstFrameAt={startupFirstFrameAt}
              viewerStartup={viewerStartup}
            />
          ) : null}
          {canViewDetails ? children : null}
          {canViewLogs ? (
            <Section
              surface='plain'
              title={t('logsTitle')}
              className={editorSectionClassName}
              description={t('logsDescription')}
            >
              <AppLogsContent app={app} />
            </Section>
          ) : null}
          {!canDiagnose ? (
            <Notice
              tone='warning'
              title={t('diagnosticsUnavailableTitle')}
              description={t('diagnosticsUnavailableDescription')}
            />
          ) : null}
        </div>
      ) : null}
    </AppResourceLayout>
  )
}

/** The technical details of the open device, with the container command the server read. */
export const AppTechnicalDetails = ({ inspectedCommand }: { inspectedCommand?: InspectedContainerCommand | null }) => {
  const { app, canViewInfrastructure } = useApplicationViewerApp()
  return (
    <AppManageTechnicalDetails
      app={app}
      canViewInfrastructure={canViewInfrastructure}
      inspectedCommand={inspectedCommand}
    />
  )
}

export const AppConfigurationSummary = ({
  app,
  canBrowseApks: allowApkBrowsing = false,
  canReviewApks = false,
  canViewInfrastructure = false,
  canConfigureEgress: allowEgressConfiguration = false,
  showEgressRoute = false,
  loading = false
}: {
  app?: AppDefinition
  canBrowseApks?: boolean
  canReviewApks?: boolean
  canViewInfrastructure?: boolean
  canConfigureEgress?: boolean
  /** Adds the Internet route line while the Egress gateways feature is on, or the device still uses a gateway. */
  showEgressRoute?: boolean
  loading?: boolean
}) => {
  const t = useTranslations('applications.detail.summary')
  const format = useFormatters()
  // The list of a reviewer has files and not uploads, so the link names the device that uses the file.
  const reviewHref = app && canReviewApks ? withQuery(pagePath('/registry/apks'), { app: app.id }) : undefined
  return (
    <Section
      surface='plain'
      title={t('title')}
      className={editorSectionClassName}
    >
      <DetailFields
        loading={loading}
        fields={[
          { label: t('name'), value: app?.name },
          {
            label: t('apk'),
            value:
              app?.uploadedApkId && app.apkOriginalName ? (
                <span className='grid justify-items-start gap-1'>
                  {allowApkBrowsing ? (
                    <ResourceLink href={reviewHref ?? pagePath('/registry/apks/[id]', { id: app.uploadedApkId })}>
                      {app.apkOriginalName}
                    </ResourceLink>
                  ) : (
                    app.apkOriginalName
                  )}
                  {reviewHref && !allowApkBrowsing ? (
                    <ResourceLink href={reviewHref}>{t('reviewApk')}</ResourceLink>
                  ) : null}
                </span>
              ) : (
                (app?.apkOriginalName ?? t('noApk'))
              )
          },
          {
            label: t('runtimeImage'),
            value:
              canViewInfrastructure && app?.containerImage ? (
                <ResourceLink
                  href={pagePath('/admin/docker/images/[hostId]/[id]', {
                    hostId: localDockerHostId,
                    id: app.containerImage
                  })}
                >
                  {app?.containerImage}
                </ResourceLink>
              ) : (
                app?.containerImage
              )
          },
          {
            label: t('profile'),
            value: app && t('profileValue', { name: app.profileName ?? 'default', mode: app.profileMode })
          },
          {
            label: t('memoryLimit'),
            value:
              app &&
              (app.memoryLimitMb === null
                ? t('runtimeDefault')
                : t('memoryValue', { value: format.number(app.memoryLimitMb) }))
          },
          {
            label: t('cpuLimit'),
            value: app && (app.cpuLimitCpus === null ? t('runtimeDefault') : t('cpuValue', { count: app.cpuLimitCpus }))
          },
          {
            label: t('outboundAccess'),
            value:
              app &&
              (allowEgressConfiguration ? (
                <ResourceLink href={appResourceHref(app.id, 'network')}>
                  {t(`outboundModes.${appOutboundAccessMode(app)}`)}
                </ResourceLink>
              ) : (
                t(`outboundModes.${appOutboundAccessMode(app)}`)
              ))
          },
          ...(showEgressRoute
            ? [
                {
                  label: t('internetRoute'),
                  value: app && (
                    <EgressRouteValue
                      route={app.egressRoute}
                      href={allowEgressConfiguration ? appResourceHref(app.id, 'network') : undefined}
                    />
                  )
                }
              ]
            : [])
        ]}
      />
    </Section>
  )
}
