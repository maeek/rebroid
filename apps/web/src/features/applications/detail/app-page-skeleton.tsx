'use client'

import { Suspense, use, useContext, type ReactNode } from 'react'
import { IconPlayerPlay, IconPlayerStop } from '@tabler/icons-react'
import { useParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { EditorFormContext } from '@/components/ui/editor-form-context'
import { FormLoadingBoundary } from '@/components/ui/form-loading-boundary'
import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import { AppLifecycleFields } from '@/features/applications/components/app-lifecycle-fields'
import { DeviceApkRow } from '@/features/applications/components/device-form/device-apk-row'
import { DeviceDisplayRows } from '@/features/applications/components/device-form/device-display-rows'
import { DeviceNameRow } from '@/features/applications/components/device-form/device-name-row'
import { getInitialCreateAppFormValues } from '@/features/applications/create/create-app-form-model'
import { AppNetworkPolicySettingsLoading } from '@/features/applications/manage/app-manage-network-policy-settings'
import { AppProfilesSection } from '@/features/applications/manage/app-manage-profiles'
import { AppManageTechnicalDetails } from '@/features/applications/manage/app-manage-technical-details'
import { AppActionsMenu, AppHeaderActionsRow } from '@/features/applications/viewer/actions/app-actions-menu'
import { AppViewerHeading } from '@/features/applications/viewer/components/heading'
import { AppResourceUsage } from '@/features/applications/viewer/diagnostics/app-resource-usage'
import { AppStartupTimingsSection } from '@/features/applications/viewer/diagnostics/app-startup-timings'
import { AppLogsLoading } from '@/features/applications/viewer/logs/app-logs-content'
import { RuntimeToolsPanelLoading } from '@/features/applications/viewer/tools/runtime-tools-panel/runtime-tools-panel-loading'
import { useRouteSection } from '@/hooks/use-route-section'
import { useStartAtTop } from '@/hooks/use-start-at-top'
import { cn } from '@/lib/utils'
import { appResourcePage, appResourceViews, type AppResourceView } from '@/shared/model/applications/app-resource-links'
import { useKnownAndroidDevice } from '@/shared/model/machines/known-machines'
import { defaultOrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import { useShellUser } from '@/shared/model/shell-user-context'
import { fullPermissions } from '@/shared/permissions/permissions'
import { AppDeviceLayout } from '@/shared/ui/device-page/app-device-layout'
import { AppResourceLayout, AppResourceOverviewLayout } from '@/shared/ui/device-page/app-resource-layout'
import { EditorPage } from '@/shared/ui/page/editor-page'
import { PageBarAction } from '@/shared/ui/page/page-action-bar'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageTop } from '@/shared/ui/page/page-top'
import { SettingsField, SettingsItem, SettingsSection, SettingsSections } from '@/shared/ui/settings/settings-layout'
import { AppLoadingDisplayContext } from './app-loading-display-context'
import { AppConfigurationSummary } from './app-resource-home'
import { AppResourceNavigation } from './app-resource-navigation'
import { AppViewerPaneLayout } from './app-viewer-pane'
import type { DisplaySize } from '@/features/applications/viewer/display/display-viewer-surfaces'

const noop = () => undefined

/** The shape of the screen until its size is read. Most devices are phones. */
const phoneSize: DisplaySize = { width: 1080, height: 2340 }

type DeviceSkeletonProps = {
  /** What a list knows of the device's screen. */
  known?: DisplaySize | null
  /** Whether the tools of a live screen will be beside it. */
  running?: boolean
}

const DeviceSkeletonFrame = ({ displaySize, running }: { displaySize: DisplaySize; running?: boolean }) => {
  const { width, height } = displaySize
  const availableWidth = 'calc(100% - var(--viewer-rail-width) - 0.5rem)'
  const availableHeight = 'var(--app-viewer-height) - var(--viewer-chrome-height) - var(--viewer-chrome-gap) - 1rem'
  return (
    <div
      className='flex min-w-0 flex-col gap-(--viewer-chrome-gap)'
      style={{
        width: `min(${availableWidth}, calc((${availableHeight}) * ${width / height}))`
      }}
    >
      <div
        data-slot='device-screen-skeleton'
        className='w-full rounded-overlay bg-black'
        style={{ aspectRatio: `${width} / ${height}` }}
      />
      <Skeleton className={cn('h-[var(--viewer-chrome-height)] w-full', !running && 'invisible')} />
    </div>
  )
}

const ConfiguredDeviceSkeleton = ({
  size,
  known,
  running
}: DeviceSkeletonProps & { size: Promise<DisplaySize | null> }) => (
  <DeviceSkeletonFrame
    displaySize={use(size) ?? known ?? phoneSize}
    running={running}
  />
)

const DeviceSkeleton = ({ known, running }: DeviceSkeletonProps) => {
  const size = useContext(AppLoadingDisplayContext)
  const frame = (
    <DeviceSkeletonFrame
      displaySize={known ?? phoneSize}
      running={running}
    />
  )
  return (
    <AppViewerPaneLayout>
      <div className='flex h-[var(--app-viewer-height)] w-full items-start justify-center gap-2 overflow-hidden p-2'>
        <Suspense fallback={frame}>
          {size ? (
            <ConfiguredDeviceSkeleton
              size={size}
              known={known}
              running={running}
            />
          ) : (
            frame
          )}
        </Suspense>
        <div className={cn('grid shrink-0 gap-1.5', !running && 'invisible')}>
          {Array.from({ length: 10 }, (_, index) => (
            <Skeleton
              key={index}
              className='size-[var(--viewer-rail-width)]'
            />
          ))}
        </div>
      </div>
    </AppViewerPaneLayout>
  )
}

const LoadingAppLayout = ({ view, children }: { view: AppResourceView; children: ReactNode }) => {
  const t = useTranslations('applications.detail.skeleton')
  const { slug = '' } = useParams<{ slug?: string }>() ?? {}
  const user = useShellUser()
  const app = useKnownAndroidDevice(slug)
  const running = app?.status === 'running'
  return (
    <AppDeviceLayout
      page={appResourcePage(view)}
      view={view}
      app={app}
      viewer={
        <DeviceSkeleton
          known={app?.displaySize}
          running={running}
        />
      }
      contained={view === 'ai-agent'}
      loading
    >
      <StandardPage className={view === 'ai-agent' ? 'min-h-0 flex-1 lg:h-full' : undefined}>
        <AppResourceLayout
          workspace={view === 'ai-agent'}
          heading={
            <AppViewerHeading
              app={app}
              loading
              showStatusBadge
            >
              <AppHeaderActionsRow>
                <PageBarAction
                  place='heading'
                  icon={running ? IconPlayerStop : IconPlayerPlay}
                  label={t(running ? 'stop' : 'start')}
                  accent={!running}
                  disabled
                >
                  {running ? (
                    <Button
                      variant='secondary'
                      disabled
                    >
                      <IconPlayerStop className='size-4' />
                      {t('stop')}
                    </Button>
                  ) : (
                    <Button disabled>
                      <IconPlayerPlay className='size-4' />
                      {t('start')}
                    </Button>
                  )}
                </PageBarAction>
                <AppActionsMenu />
              </AppHeaderActionsRow>
            </AppViewerHeading>
          }
          navigation={
            <AppResourceNavigation
              appId={slug}
              canViewAuditActivity={user?.isPlatformAdmin ?? true}
              active={view}
              permissions={user?.permissions ?? fullPermissions}
              isForeignOwnedApp={false}
              loading={!slug}
            />
          }
          status={null}
        >
          {children}
        </AppResourceLayout>
      </StandardPage>
    </AppDeviceLayout>
  )
}

const AppOverviewSkeleton = () => (
  <LoadingAppLayout view='overview'>
    <AppResourceOverviewLayout summary={<AppConfigurationSummary loading />} />
  </LoadingAppLayout>
)

const AppManagePageSkeleton = () => {
  const t = useTranslations('applications.manage')
  const values = getInitialCreateAppFormValues(defaultOrchestratorUiSettings)
  return (
    <LoadingAppLayout view='configuration'>
      <FormLoadingBoundary>
        <EditorPage className='gap-6 pb-16'>
          <EditorFormContext.Provider value={false}>
            <SettingsSections>
              <SettingsSection title={t('form.sectionDevice')}>
                <DeviceNameRow
                  name={values.name}
                  onNameChange={noop}
                  disabled
                  icon={{ iconPreview: null, autoExtractIcon: false, pending: false, onIconChange: noop }}
                />
              </SettingsSection>
              <SettingsSection title={t('form.sectionApp')}>
                <DeviceApkRow
                  uploadedApk={null}
                  label={t('form.apkLabel')}
                  description={t('form.apkNextStart')}
                  pendingApkName={null}
                  isUploadingApk={false}
                  apkUploadProgress={null}
                  onApkSelect={noop}
                  onSavedApkSelect={noop}
                  uploadDisabled
                  disabled
                />
              </SettingsSection>
              <SettingsSection
                title={t('environment.title')}
                description={t('environment.description')}
              >
                <SettingsField
                  label={t('environment.image')}
                  description={t('environment.imageFallbackDescription')}
                  wide
                >
                  <Skeleton className='touch-control h-9 w-full' />
                </SettingsField>
                <DeviceDisplayRows
                  values={values}
                  onChange={noop}
                  isDefault={false}
                  disabled
                />
                <SettingsItem
                  title={t('environment.outboundTraffic')}
                  description={t('environment.outboundApprovedOnly')}
                >
                  <Skeleton className='touch-control h-8 w-20' />
                </SettingsItem>
              </SettingsSection>
              <SettingsSection title={t('form.sectionLifecycle')}>
                <AppLifecycleFields
                  disabled
                  showSession
                  showResources
                  values={values}
                  resourceLimits={null}
                  onChange={noop}
                />
              </SettingsSection>
            </SettingsSections>
          </EditorFormContext.Provider>
        </EditorPage>
      </FormLoadingBoundary>
    </LoadingAppLayout>
  )
}

export const AppProfilesPageSkeleton = () => (
  <AppDeviceLayout
    page={appResourcePage('profiles')}
    view='profiles'
    viewer={<DeviceSkeleton />}
    loading
  >
    <EditorPage>
      <PageContent>
        <AppViewerHeading loading />
        <AppProfilesSection
          profiles={[]}
          onRemove={noop}
          loading
        />
      </PageContent>
    </EditorPage>
  </AppDeviceLayout>
)

/** What the server adds to a section, while it loads. The rest of the section is already there. */
export const AppSectionLoading = ({ activity }: { activity: ReactNode }) => {
  const view = useRouteSection(appResourceViews)
  return (
    <>
      <PageTop />
      {view === 'activity' ? activity : null}
      {view === 'diagnostics' ? <AppManageTechnicalDetails loading /> : null}
    </>
  )
}

/** The whole page while the device loads, shaped like the section the address names. */
export const AppPageSkeleton = ({ activity, view: shownView }: { activity?: ReactNode; view?: AppResourceView }) => {
  useStartAtTop()
  const t = useTranslations('applications.detail.home')
  const routeView = useRouteSection(appResourceViews)
  const view = shownView ?? routeView
  if (view === 'configuration') return <AppManagePageSkeleton />
  if (view === 'network')
    return (
      <LoadingAppLayout view='network'>
        <FormLoadingBoundary>
          <EditorPage>
            <AppNetworkPolicySettingsLoading />
          </EditorPage>
        </FormLoadingBoundary>
      </LoadingAppLayout>
    )
  if (view === 'profiles') return <AppProfilesPageSkeleton />
  if (view === 'diagnostics')
    return (
      <LoadingAppLayout view='diagnostics'>
        <AppResourceUsage loading />
        <AppStartupTimingsSection loading />
        <AppManageTechnicalDetails loading />
        <Section
          surface='band'
          title={t('logsTitle')}
          description={t('logsDescription')}
        >
          <AppLogsLoading />
        </Section>
      </LoadingAppLayout>
    )
  if (view === 'activity')
    return <LoadingAppLayout view='activity'>{activity ?? <Skeleton className='h-80 w-full' />}</LoadingAppLayout>
  if (view === 'ai-agent' || view === 'workflows' || view === 'files')
    return (
      <LoadingAppLayout view={view}>
        <RuntimeToolsPanelLoading toolId={view} />
      </LoadingAppLayout>
    )
  return <AppOverviewSkeleton />
}
