'use client'

import { Suspense, use, useContext } from 'react'
import { IconPlayerPlay } from '@tabler/icons-react'
import { useSearchParams } from 'next/navigation'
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
import { defaultOrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import { fullPermissions } from '@/shared/permissions/permissions'
import { EditorPage } from '@/shared/ui/page/editor-page'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import {
  SettingsBlock,
  SettingsField,
  SettingsItem,
  SettingsSection,
  SettingsSections
} from '@/shared/ui/settings/settings-layout'
import { AppDeviceLayout } from './app-device-layout'
import { AppLoadingDisplayContext } from './app-loading-display-context'
import { AppConfigurationSummary } from './app-resource-home'
import { AppResourceLayout, AppResourceOverviewLayout } from './app-resource-layout'
import { AppResourceNavigation } from './app-resource-navigation'
import { AppViewerPaneLayout } from './app-viewer-pane'
import type { DisplaySize } from '@/features/applications/viewer/display/display-viewer-surfaces'
import type { AppResourceView } from '@/shared/model/applications/app-resource-links'

const noop = () => undefined

const DeviceSkeletonFrame = ({ displaySize }: { displaySize?: DisplaySize | null }) => {
  if (!displaySize) return <Skeleton className='h-full min-w-0 flex-1 rounded-overlay' />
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
      <Skeleton
        data-slot='device-screen-skeleton'
        className='w-full rounded-overlay'
        style={{ aspectRatio: `${width} / ${height}` }}
      />
      <Skeleton className='h-[var(--viewer-chrome-height)] w-full' />
    </div>
  )
}

const ConfiguredDeviceSkeleton = ({ size }: { size: Promise<DisplaySize | null> }) => (
  <DeviceSkeletonFrame displaySize={use(size)} />
)

const DeviceSkeleton = () => {
  const size = useContext(AppLoadingDisplayContext)
  return (
    <AppViewerPaneLayout placement='top'>
      <div className='flex h-[var(--app-viewer-height)] w-full items-start justify-center gap-2 overflow-hidden p-2'>
        <Suspense fallback={<DeviceSkeletonFrame />}>
          {size ? <ConfiguredDeviceSkeleton size={size} /> : <DeviceSkeletonFrame />}
        </Suspense>
        <div className='grid shrink-0 gap-1.5'>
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

const LoadingAppLayout = ({ view, children }: { view?: AppResourceView; children: React.ReactNode }) => {
  return (
    <AppDeviceLayout
      view={view ?? 'overview'}
      viewer={<DeviceSkeleton />}
      contained={view === 'ai-agent'}
      loading
    >
      <StandardPage className={view === 'ai-agent' ? 'min-h-0 flex-1 lg:h-full' : undefined}>
        <AppResourceLayout
          workspace={view === 'ai-agent'}
          heading={
            <AppViewerHeading
              loading
              showStatusBadge
            >
              <AppHeaderActionsRow>
                <Button disabled>
                  <IconPlayerPlay className='size-4' />
                  Start
                </Button>
                <AppActionsMenu />
              </AppHeaderActionsRow>
            </AppViewerHeading>
          }
          navigation={
            <AppResourceNavigation
              appId=''
              canViewAuditActivity
              active={view}
              permissions={fullPermissions}
              isForeignOwnedApp={false}
              loading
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

const AppOverviewSkeleton = ({ view }: { view?: 'overview' }) => (
  <LoadingAppLayout view={view}>
    <AppResourceOverviewLayout summary={<AppConfigurationSummary loading />} />
  </LoadingAppLayout>
)

export const AppManagePageSkeleton = () => {
  const values = getInitialCreateAppFormValues(defaultOrchestratorUiSettings)
  return (
    <LoadingAppLayout view='configuration'>
      <FormLoadingBoundary>
        <EditorPage className='gap-6 pb-16'>
          <EditorFormContext.Provider value={false}>
            <SettingsSections>
              <SettingsSection title='Device'>
                <DeviceNameRow
                  name={values.name}
                  onNameChange={noop}
                  disabled
                  icon={{ iconPreview: null, autoExtractIcon: false, pending: false, onIconChange: noop }}
                />
              </SettingsSection>
              <SettingsSection title='App'>
                <DeviceApkRow
                  uploadedApk={null}
                  label='APK'
                  description='A new APK installs the next time the device starts.'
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
                title='Android environment'
                description='Image and display changes apply the next time the device starts. Its data is kept.'
              >
                <SettingsField
                  label='Android image'
                  description='Container image used to boot Android.'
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
                  title='Outbound traffic'
                  description='Approved destinations only.'
                >
                  <Skeleton className='touch-control h-8 w-20' />
                </SettingsItem>
              </SettingsSection>
              <SettingsSection title='Lifecycle and resources'>
                <SettingsBlock>
                  <AppLifecycleFields
                    disabled
                    showSession
                    showResources
                    values={values}
                    resourceLimits={null}
                    onChange={noop}
                  />
                </SettingsBlock>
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

export const AppPageSkeleton = ({ activity }: { activity?: React.ReactNode } = {}) => (
  <Suspense fallback={<AppOverviewSkeleton />}>
    <AppRouteSkeleton activity={activity} />
  </Suspense>
)

const AppRouteSkeleton = ({ activity }: { activity?: React.ReactNode }) => {
  const view = useSearchParams().get('view')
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
          title='Application logs'
          description='Inspect startup output and Android logs.'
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
  return <AppOverviewSkeleton view='overview' />
}
