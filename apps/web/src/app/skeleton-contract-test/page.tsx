import { cookies } from 'next/headers'
import { notFound } from 'next/navigation'
import { OperatorApksClient } from '@/features/applications/apks/pages/catalog/operator-client'
import { OperatorApksLoading } from '@/features/applications/apks/pages/catalog/operator-loading'
import { ApkLibraryPageClient } from '@/features/applications/apks/pages/library/page-client'
import { ApkLibraryPageLoading } from '@/features/applications/apks/pages/library/page-skeleton'
import { CreateAppPageLoading } from '@/features/applications/create/create-app-page-loading'
import { CreateAppPreview } from '@/features/applications/create/create-app-preview'
import { AppLoadingDisplayContext } from '@/features/applications/detail/app-loading-display-context'
import { AppPageSkeleton, AppProfilesPageSkeleton } from '@/features/applications/detail/app-page-skeleton'
import { AppResourcePreview } from '@/features/applications/detail/app-resource-preview'
import { appResourcePreviewFeatures } from '@/features/applications/detail/app-resource-preview-data'
import { AppsGalleryPreview, GalleryShortcutsPreview } from '@/features/applications/list/apps-gallery-preview'
import { AppsPageSkeleton } from '@/features/applications/list/apps-page-skeleton'
import { AddDeviceChooser } from '@/features/applications/pages/devices/add-device-chooser'
import { InventoryPreview } from '@/features/applications/pages/devices/inventory-preview'
import { inventoryPreviewExternal } from '@/features/applications/pages/devices/inventory-preview-data'
import { DevicesLoading } from '@/features/applications/pages/devices/loading'
import { DeviceDetailShell, DeviceDetails } from '@/features/applications/pages/external-devices/device-detail-layout'
import {
  ExternalDetailConnection,
  ExternalDeviceAgent
} from '@/features/applications/pages/external-devices/device-detail-tools'
import { ExternalDevicesPage } from '@/features/applications/pages/external-devices/page-client'
import { StartupTimingsPreview } from '@/features/applications/viewer/diagnostics/startup-timings-preview'
import { PinnedViewerProvider } from '@/features/applications/viewer/mini-player/pinned-viewer-provider'
import {
  AutomationCreatePageSkeleton,
  AutomationEditorPageSkeleton,
  AutomationsListPageSkeleton,
  AutomationTriggersPageSkeleton,
  AutomationTracesPageSkeleton
} from '@/features/automations/automations-page/automation-page-skeletons'
import { WorkflowEditorPreview } from '@/features/automations/automations-page/editor/workflow-editor-preview'
import { WorkflowStartsPreview } from '@/features/automations/automations-page/editor/workflow-starts-preview'
import { AutomationsListPage } from '@/features/automations/automations-page/list/automations-list-page'
import { AutomationRunPreview } from '@/features/automations/automations-page/traces/automation-run-preview'
import { AutomationTracesPage } from '@/features/automations/automations-page/traces/automation-traces-page'
import { AutomationTriggersPreview } from '@/features/automations/automations-page/triggers/automation-triggers-preview'
import { ActiveWorkflowRunsPage } from '@/features/automations/pages/active-workflow-runs/active-workflow-runs-page'
import { AllRunsContent, AllRunsLoading } from '@/features/automations/pages/active-workflow-runs/all-runs-content'
import { WebhooksPage, WebhooksPageSkeleton } from '@/features/automations/pages/webhooks/page'
import { historyQueryFromSearchParams } from '@/features/automations/pages/workflow-grid-query'
import { PlatformOperationsPreview } from '@/features/platform/components/platform-operations-preview'
import { PlatformOverviewPageClient } from '@/features/platform/components/platform-overview-page-client'
import {
  OverviewLandingSkeleton,
  PlatformOverviewPageSkeleton
} from '@/features/platform/components/platform-overview-page-skeleton'
import { RuntimeContainerDetailPageLoading } from '@/features/platform/components/platform-page-skeletons/platform-container-detail-page-skeleton'
import {
  RuntimeImageDetailPageLoading,
  RuntimeNetworkDetailPageLoading
} from '@/features/platform/components/platform-page-skeletons/platform-resource-detail-page-skeleton'
import { RuntimeContainersPageClient } from '@/features/platform/components/runtime-containers-page-client'
import { SkeletonContractFixture } from '@/features/platform/components/skeleton-contract-fixture'
import { FirewallPageClient } from '@/features/platform/pages/firewall/page-client'
import { FirewallPageLoading } from '@/features/platform/pages/firewall/page-loading'
import { OverviewCreationButtons } from '@/features/platform/pages/platform-overview/creation-buttons'
import { ImageBuilderPreview } from '@/features/platform/pages/runtime-image-builder/image-builder-preview'
import {
  FeaturesPreview,
  OcrServiceSettingsPreview,
  ServicesPreview,
  InfrastructureServicePreview,
  servicesPreviewHealth,
  inventoryPreviewManifest,
  servicesPreviewManifest
} from '@/features/platform/services/services-preview'
import { AppActivityLoading, ActivityPageSkeleton } from '@/features/settings/activity/activity-page-skeleton'
import { CastingSettingsPageClient } from '@/features/settings/casting/casting-settings-page-client'
import { CastingPageLoading } from '@/features/settings/casting/pages/casting/page-skeleton'
import {
  AiProvidersPageSkeleton,
  AiProviderEditPageSkeleton
} from '@/features/settings/orchestrator/ai-providers/ai-provider-page-skeletons'
import { AiProvidersPreview } from '@/features/settings/orchestrator/ai-providers/ai-providers-preview'
import { PlatformRuntimePageSkeleton } from '@/features/settings/orchestrator/platform-runtime-page-skeleton'
import { PlatformRuntimeUnavailable } from '@/features/settings/orchestrator/platform-runtime-unavailable'
import { RuntimeSettingsPreview } from '@/features/settings/orchestrator/runtime-settings-preview'
import { ScheduledTasksPageSkeleton } from '@/features/settings/scheduled-tasks/scheduled-tasks-page/scheduled-tasks-page-skeleton'
import { ScheduledTasksPreview } from '@/features/settings/scheduled-tasks/scheduled-tasks-page/scheduled-tasks-preview'
import { SystemResourcesContent } from '@/features/settings/system/system-resources-content'
import { SystemResourcesPageSkeleton } from '@/features/settings/system/system-resources-page-skeleton'
import { GroupsSettings } from '@/features/settings/users/groups-settings'
import { UserEditorPreview } from '@/features/settings/users/user-editor-preview'
import {
  UsersPageSkeleton,
  GroupsPageSkeleton,
  UserEditPageSkeleton,
  GroupEditPageSkeleton
} from '@/features/settings/users/user-page-skeletons'
import { ConsoleShellPreview } from '@/features/shell/components/console-shell-preview'
import { ShortcutSidebar } from '@/features/shortcuts/shortcut-sidebar'
import { actionOk } from '@/shared/actions/action-result'
import { defaultWorkflowHistoryRetentionDays } from '@/shared/contracts/scheduled-task'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { defaultOrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import {
  parseSidebarCollapsed,
  shortcutsCollapsedCookie,
  sidebarCollapsedCookie
} from '@/shared/model/settings/sidebar-preference'
import { ActionFeedbackPreview } from '@/shared/testing/action-feedback-preview'
import { applicationPreview } from '@/shared/testing/application-preview'
import { previewWorkflow, previewWorkflowGridRow } from '@/shared/testing/automation-preview'
import { FeedbackPreview } from '@/shared/testing/feedback-preview'
import { FieldFeedbackPreview } from '@/shared/testing/field-feedback-preview'
import { ImmediateFeedbackPreview } from '@/shared/testing/immediate-feedback-preview'
import { InteractionPolishPreview } from '@/shared/testing/interaction-polish-preview'
import { PageFailurePreview } from '@/shared/testing/page-failure-preview'
import { ReorderRefreshDisclosurePreview } from '@/shared/testing/reorder-refresh-disclosure-preview'
import { ResourceNavigationPreview } from '@/shared/testing/resource-navigation-preview'
import { SearchMenuLogPreview } from '@/shared/testing/search-menu-log-preview'
import { WorkspaceSearchPreview } from '@/shared/testing/workspace-search-preview'
import {
  AppActivityPreview,
  AuditLogPreview,
  GeneralSettingsPreview,
  SecuritySettingsPreview,
  ConsoleDefaultsPreview,
  ResourceChartsPreview,
  UsersListPreview
} from './preview-compositions'

export const dynamic = 'force-dynamic'

export default async function SkeletonContractPage({
  searchParams
}: {
  searchParams: Promise<{
    editor?: string
    view?: string
    recentApps?: string
    workflows?: string
    display?: string
    workflowName?: string
  }>
}) {
  if (process.env.ENABLE_SKELETON_CONTRACT_ROUTE !== '1') notFound()

  const params = await searchParams
  const { editor, workflows, recentApps, display, workflowName } = params
  if (editor === 'workspace-search-overview')
    return (
      <WorkspaceSearchPreview>
        <OverviewLandingSkeleton />
      </WorkspaceSearchPreview>
    )
  if (editor === 'workspace-search-create')
    return (
      <WorkspaceSearchPreview>
        <AddDeviceChooser />
      </WorkspaceSearchPreview>
    )
  if (editor === 'workspace-search' || editor === 'workspace-search-baseline')
    return (
      <WorkspaceSearchPreview enabled={editor === 'workspace-search'}>
        <InventoryPreview />
      </WorkspaceSearchPreview>
    )
  if (editor === 'apk-library-loading' || editor === 'apk-review-loading')
    return (
      <ConsoleShellPreview>
        {editor === 'apk-library-loading' ? <OperatorApksLoading /> : <ApkLibraryPageLoading />}
      </ConsoleShellPreview>
    )
  if (editor === 'apk-library-empty' || editor === 'apk-library-read-only')
    return (
      <ConsoleShellPreview>
        <OperatorApksClient
          entries={[]}
          canCreate
          canUpload={editor === 'apk-library-empty'}
          canPublish={editor === 'apk-library-empty'}
        />
      </ConsoleShellPreview>
    )
  if (editor === 'apk-review-empty')
    return (
      <ConsoleShellPreview>
        <ApkLibraryPageClient initialData={{ entries: [], canBlock: true, canDelete: true }} />
      </ConsoleShellPreview>
    )
  if (editor === 'action-feedback') return <ActionFeedbackPreview />
  if (editor === 'resource-navigation') return <ResourceNavigationPreview />
  if (editor === 'search-menu-log') return <SearchMenuLogPreview />
  if (editor === 'reorder-refresh-disclosure') return <ReorderRefreshDisclosurePreview />
  if (editor === 'immediate-feedback') return <ImmediateFeedbackPreview />
  if (editor === 'field-feedback') return <FieldFeedbackPreview />
  if (editor === 'interaction-polish') return <InteractionPolishPreview />
  if (editor === 'services-unavailable') return <ServicesPreview unavailable />
  if (editor === 'resources-unavailable')
    return (
      <SystemResourcesContent
        systemError
        resourcesError
      />
    )
  if (editor === 'display-offline' || editor === 'display-sessions' || editor === 'display-published-ports')
    return (
      <CastingSettingsPageClient
        containerId={editor === 'display-sessions' ? 'preview-display-container' : undefined}
        initialHealth={
          editor === 'display-offline'
            ? { ok: false, status: 'offline', message: 'Display service is offline.' }
            : {
                ok: true,
                status: 'healthy',
                message: 'Display sidecar API is responding.',
                details: {
                  containerName: 'rebroid-display-sidecar',
                  image: 'rebroid/display-sidecar:local',
                  port: 4300,
                  publishedHostPort:
                    editor === 'display-published-ports'
                      ? Array.from({ length: 120 }, (_, index) => 40000 + index).join(', ')
                      : null
                }
              }
        }
        initialSessions={[]}
        applications={[]}
        owners={[]}
      />
    )
  if (editor === 'runtime-unavailable') return <PlatformRuntimeUnavailable />
  if (editor === 'service-docker-unavailable')
    return (
      <InfrastructureServicePreview
        serviceId='docker'
        unavailable
      />
    )
  if (editor === 'failure-unavailable') return <PageFailurePreview kind='unavailable' />
  if (editor === 'failure-not-found') return <PageFailurePreview kind='not-found' />
  if (editor === 'failure-error') return <PageFailurePreview kind='error' />
  if (editor === 'feedback') return <FeedbackPreview />
  if (editor === 'app-loading')
    return (
      <main className='min-h-screen bg-background pt-(--console-top-inset)'>
        <FeatureFlagsProvider manifest={appResourcePreviewFeatures}>
          <CreateAppPageLoading />
        </FeatureFlagsProvider>
      </main>
    )
  if (editor === 'app-resource-loading')
    return (
      <main className='min-h-screen bg-background pt-(--console-top-inset)'>
        <FeatureFlagsProvider manifest={appResourcePreviewFeatures}>
          <AppLoadingDisplayContext
            value={Promise.resolve(
              display === 'tablet' ? { width: 1600, height: 1000 } : { width: 1080, height: 2340 }
            )}
          >
            <AppPageSkeleton activity={<AppActivityLoading />} />
          </AppLoadingDisplayContext>
        </FeatureFlagsProvider>
      </main>
    )
  if (editor === 'app-profiles-loading')
    return (
      <main className='min-h-screen bg-background pt-(--console-top-inset)'>
        <AppProfilesPageSkeleton />
      </main>
    )
  if (editor === 'startup-timings') return <StartupTimingsPreview />
  if (editor === 'apps-gallery') return <AppsGalleryPreview />
  const previewShortcuts = async (empty = false, large = false) => (
    <ShortcutSidebar initialCollapsed={parseSidebarCollapsed((await cookies()).get(shortcutsCollapsedCookie)?.value)}>
      <GalleryShortcutsPreview
        empty={empty}
        large={large}
      />
    </ShortcutSidebar>
  )
  if (editor === 'apps-shortcuts-empty' || editor === 'apps-shortcuts-saved' || editor === 'apps-shortcuts-large') {
    const large = editor === 'apps-shortcuts-large'
    return (
      <ConsoleShellPreview shortcuts={await previewShortcuts(editor === 'apps-shortcuts-empty', large)}>
        <AppsGalleryPreview
          large={large}
          sparse={!large}
        />
      </ConsoleShellPreview>
    )
  }
  if (editor === 'device-inventory-loading')
    return (
      <ConsoleShellPreview
        manifest={inventoryPreviewManifest}
        canEnrollExternalDevices
      >
        <DevicesLoading />
      </ConsoleShellPreview>
    )
  if (
    editor === 'device-inventory' ||
    editor === 'device-inventory-outage' ||
    editor === 'device-inventory-empty-outage' ||
    editor === 'device-inventory-partial' ||
    editor === 'device-inventory-enroll' ||
    editor === 'device-inventory-empty' ||
    editor === 'device-inventory-empty-partial'
  )
    return (
      <ConsoleShellPreview
        manifest={inventoryPreviewManifest}
        canEnrollExternalDevices
      >
        <InventoryPreview
          empty={editor.startsWith('device-inventory-empty')}
          outage={editor.endsWith('-outage')}
          partial={editor === 'device-inventory-partial' || editor === 'device-inventory-empty-partial'}
          enrollOnly={editor === 'device-inventory-enroll'}
        />
      </ConsoleShellPreview>
    )
  if (editor === 'add-device' || editor === 'add-device-loading')
    return (
      <ConsoleShellPreview
        manifest={inventoryPreviewManifest}
        canEnrollExternalDevices
      >
        <AddDeviceChooser loading={editor === 'add-device-loading'} />
      </ConsoleShellPreview>
    )
  if (editor === 'external-device-workspace') {
    const device = inventoryPreviewExternal[display === 'disconnected' ? 1 : 0]
    const view = params.view === 'ai-agent' || params.view === 'connection' ? params.view : 'overview'
    return (
      <ConsoleShellPreview manifest={inventoryPreviewManifest}>
        <DeviceDetailShell
          device={device}
          canUse
          attachmentId={device.connection.attachmentId}
          views={['overview', 'connection', 'diagnostics', 'ai-agent']}
          view={view}
        >
          {view === 'connection' && (
            <ExternalDetailConnection
              initial={device}
              viewerAttachmentId={device.connection.attachmentId}
              enabled
              canEnroll
              canUse
              owned
            />
          )}
          {view === 'ai-agent' && device.connection.attachmentId && (
            <ExternalDeviceAgent
              device={device}
              attachmentId={device.connection.attachmentId}
              canSaveWorkflow={false}
              contextualSuggestionsEnabled={false}
            />
          )}
          {view === 'overview' && <DeviceDetails device={device} />}
        </DeviceDetailShell>
      </ConsoleShellPreview>
    )
  }
  if (editor === 'external-connect-check')
    return (
      <ConsoleShellPreview>
        <ExternalDetailConnection
          initial={inventoryPreviewExternal[1]}
          enabled
          canEnroll
          canUse
          owned
        />
      </ConsoleShellPreview>
    )
  if (editor === 'external-device-gallery')
    return (
      <ConsoleShellPreview
        manifest={inventoryPreviewManifest}
        canEnrollExternalDevices
      >
        <ExternalDevicesPage
          availability={{ enabled: true, status: 'available' }}
          administrator={false}
          canEnroll
          canConnect
          userId='preview-owner'
          initialDevices={Array.from({ length: 20 }, (_, i) => ({
            id: '00000000-0000-4000-8000-' + String(i + 1).padStart(12, '0'),
            kind: 'external',
            transport: 'tcp',
            name: 'Lab phone ' + String(i + 1).padStart(2, '0'),
            ownerUserId: 'preview-owner',
            createdAt: '2026-01-01T12:00:00Z',
            connection: {
              state: i === 1 ? 'disconnected' : 'ready',
              attachmentId: i === 1 ? null : '10000000-0000-4000-8000-' + String(i + 1).padStart(12, '0'),
              attemptId: null,
              observedAt: null,
              failure: null,
              displaySize: i === 2 ? { width: 1920, height: 1080 } : undefined
            }
          }))}
        />
      </ConsoleShellPreview>
    )
  if (editor === 'apps-gallery-shell')
    return (
      <ConsoleShellPreview
        manifest={inventoryPreviewManifest}
        canEnrollExternalDevices
        shortcuts={await previewShortcuts()}
      >
        <AppsGalleryPreview />
      </ConsoleShellPreview>
    )
  if (editor === 'apps-gallery-large') return <AppsGalleryPreview large />
  if (editor === 'containers-large' || editor === 'workspace-search-containers') {
    const Shell = editor === 'workspace-search-containers' ? WorkspaceSearchPreview : ConsoleShellPreview
    const items = Array.from({ length: 240 }, (_, index) => {
      const shortId = (index + 1).toString(16).padStart(12, '0')
      return {
        id: shortId.padEnd(64, '0'),
        shortId,
        names: [`worker-${String(index + 1).padStart(3, '0')}`],
        image: 'local/worker:latest',
        imageId: 'worker-image',
        command: 'worker',
        createdAt: '2026-01-01T00:00:00Z',
        state: 'running',
        status: 'Up',
        labels: {},
        managed: false,
        orphaned: false,
        applicationId: null,
        component: null,
        ports: [],
        networks: ['bridge']
      }
    })
    return (
      <Shell>
        <RuntimeContainersPageClient
          gridQuery={{ ownership: 'all' }}
          containersGrid={{
            items,
            orphanedCount: 0,
            facets: { states: ['running'], applications: [], images: ['local/worker:latest'], networks: ['bridge'] }
          }}
        />
      </Shell>
    )
  }
  if (editor === 'apps-gallery-snapshot') return <AppsGalleryPreview withSnapshot />
  if (editor === 'apps-gallery-loading') return <AppsPageSkeleton />
  if (editor === 'overview')
    return (
      <ConsoleShellPreview
        enableQueries
        shortcuts={await previewShortcuts()}
      >
        <PlatformOverviewPageClient
          ownerId='preview'
          administrator
          creationActions={
            <OverviewCreationButtons
              canCreate
              canEnroll
            />
          }
        />
      </ConsoleShellPreview>
    )
  if (editor === 'active-workflow-runs')
    return (
      <ActiveWorkflowRunsPage
        runs={[
          {
            id: 'run-queued',
            automationId: 'workflow-1',
            workflowName: 'Inventory scan',
            targetDeviceId: 'preview-app',
            createdAt: '2026-11-12T12:30:00Z',
            status: 'queued'
          },
          {
            id: 'run-running',
            automationId: 'workflow-2',
            workflowName: 'Order sync',
            targetDeviceId: 'preview-app',
            createdAt: '2026-11-12T12:00:00Z',
            status: 'running'
          }
        ]}
        targets={{ 'preview-app': 'Warehouse scanner' }}
      />
    )
  if (editor === 'workflow-runs-loading') return <AllRunsLoading />
  if (editor === 'workflow-webhooks-loading') return <WebhooksPageSkeleton />
  if (editor === 'workflow-webhooks')
    return (
      <WebhooksPage
        enabled
        endpoints={[
          {
            id: 'release',
            name: 'Release published',
            enabled: true,
            expiresAt: null,
            lastTriggeredAt: null,
            listenerCount: 1
          },
          {
            id: 'uploads',
            name: 'Incoming uploads',
            enabled: true,
            expiresAt: null,
            lastTriggeredAt: null,
            listenerCount: 2
          }
        ]}
      />
    )
  if (editor === 'workflow-runs-empty') return <AllRunsContent gridQuery={historyQueryFromSearchParams(params)} />
  if (editor === 'workflow-schedules-empty') return <AutomationTriggersPreview empty />
  if (editor === 'workflow-webhooks-empty')
    return (
      <WebhooksPage
        enabled
        endpoints={[]}
      />
    )
  if (editor === 'workflow-starts' || editor === 'workflow-starts-empty')
    return (
      <FeatureFlagsProvider manifest={appResourcePreviewFeatures}>
        <WorkflowStartsPreview empty={editor === 'workflow-starts-empty'} />
      </FeatureFlagsProvider>
    )
  if (editor === 'workflow') return <WorkflowEditorPreview />
  if (editor === 'workflow-shell')
    return (
      <ConsoleShellPreview
        manifest={appResourcePreviewFeatures}
        shortcuts={await previewShortcuts()}
      >
        <WorkflowEditorPreview canDraftFromPrompt />
      </ConsoleShellPreview>
    )
  if (editor === 'workflow-long') return <WorkflowEditorPreview long />
  if (editor === 'workflow-references') return <WorkflowEditorPreview withReferences />
  if (editor === 'agent') return <AppResourcePreview agent />
  if (editor === 'workflow-create') return <WorkflowEditorPreview creating />
  if (editor === 'workflow-loading') return <AutomationEditorPageSkeleton />
  if (editor === 'workflow-create-loading') return <AutomationCreatePageSkeleton />
  if (editor === 'workflows')
    return (
      <AutomationsListPage
        initialApplications={[
          { id: applicationPreview.id, name: applicationPreview.name, kind: 'managed' },
          { id: 'preview-phone', name: 'External lab phone', kind: 'external' }
        ]}
        workflowHistoryRetention={actionOk({ retentionDays: defaultWorkflowHistoryRetentionDays, enabled: true })}
        automationsPage={{
          items: [
            {
              ...previewWorkflowGridRow,
              targetDeviceIds: [applicationPreview.id, 'preview-phone'],
              tags: [{ name: 'Inventory', color: '#2563eb' }],
              lastStatus: 'failed',
              lastRunAt: '2026-11-07T10:00:00Z',
              lastRunId: 'preview-run'
            }
          ],
          total: 1,
          page: 1,
          pageSize: 20,
          facets: { tags: [], targetDeviceIds: [applicationPreview.id] }
        }}
        gridQuery={{}}
      />
    )
  if (editor === 'run-history')
    return (
      <AutomationTracesPage
        applications={[applicationPreview]}
        automation={workflowName ? { ...previewWorkflow, name: workflowName } : previewWorkflow}
        gridQuery={historyQueryFromSearchParams(params)}
        runs={[]}
      />
    )
  if (editor === 'workflows-loading') return <AutomationsListPageSkeleton canManageHistoryRetention />
  if (editor === 'triggers-loading') return <AutomationTriggersPageSkeleton />
  if (editor === 'run-history-loading') return <AutomationTracesPageSkeleton />
  if (editor === 'overview-loading') return <PlatformOverviewPageSkeleton />
  if (editor === 'container-loading') return <RuntimeContainerDetailPageLoading />
  if (editor === 'image-loading') return <RuntimeImageDetailPageLoading />
  if (editor === 'network-loading') return <RuntimeNetworkDetailPageLoading />
  if (editor === 'activity') return <AuditLogPreview />
  if (editor === 'activity-loading') return <ActivityPageSkeleton />
  if (editor === 'display-sessions-loading') return <CastingPageLoading />
  if (editor === 'resources-loading') return <SystemResourcesPageSkeleton />
  if (editor === 'users-list-loading') return <UsersPageSkeleton />
  if (editor === 'groups-list-loading') return <GroupsPageSkeleton />
  if (editor === 'user-loading') return <UserEditPageSkeleton />
  if (editor === 'group-loading') return <GroupEditPageSkeleton />
  if (editor === 'ai-connection-loading') return <AiProviderEditPageSkeleton />

  if (editor === 'console-shell') {
    const requestCookies = await cookies()
    const manifest = workflows === '1' ? servicesPreviewManifest() : undefined
    return (
      <ConsoleShellPreview
        initialSidebarCollapsed={parseSidebarCollapsed(requestCookies.get(sidebarCollapsedCookie)?.value)}
        recentApps={
          recentApps === '1'
            ? [
                {
                  id: 'starting-app',
                  name: 'Starting app',
                  status: 'provisioning',
                  statusLabel: 'Booting Android',
                  openedAt: 3
                },
                { id: 'stopped-app', name: 'Stopped app', status: 'stopped', canStart: true, openedAt: 2 },
                { id: 'running-app', name: 'Running app', status: 'running', statusLabel: 'Running', openedAt: 1 }
              ]
            : undefined
        }
        manifest={
          manifest && {
            ...manifest,
            features: manifest.features.filter(feature => feature.key === 'feature.workflows')
          }
        }
      />
    )
  }
  if (editor === 'workspace-search-device') {
    return (
      <PinnedViewerProvider>
        <WorkspaceSearchPreview>
          <AppResourcePreview docked />
        </WorkspaceSearchPreview>
      </PinnedViewerProvider>
    )
  }
  if (editor === 'docked-viewer') {
    const requestCookies = await cookies()
    return (
      <PinnedViewerProvider>
        <ConsoleShellPreview
          shortcuts={await previewShortcuts()}
          initialSidebarCollapsed={parseSidebarCollapsed(requestCookies.get(sidebarCollapsedCookie)?.value)}
        >
          <AppResourcePreview docked />
        </ConsoleShellPreview>
      </PinnedViewerProvider>
    )
  }
  if (editor === 'triggers') return <AutomationTriggersPreview />
  if (editor === 'policies-loading')
    return (
      <FeatureFlagsProvider manifest={servicesPreviewManifest(true)}>
        <FirewallPageLoading />
      </FeatureFlagsProvider>
    )
  if (editor === 'policies' || editor === 'service-firewall' || editor === 'workspace-search-policies') {
    const firewall = (
      <FeatureFlagsProvider manifest={servicesPreviewManifest(true)}>
        <FirewallPageClient
          initialApplications={[applicationPreview]}
          initialSettings={defaultOrchestratorUiSettings.services.firewall}
          container={
            editor === 'service-firewall'
              ? { id: 'preview-firewall-container', name: 'rebroid-firewall-agent' }
              : undefined
          }
          initialHealth={
            editor === 'service-firewall'
              ? servicesPreviewHealth.services.firewall
              : { ok: true, status: 'healthy', message: 'Network policy agent is responding.' }
          }
        />
      </FeatureFlagsProvider>
    )
    return editor === 'workspace-search-policies' ? (
      <WorkspaceSearchPreview>{firewall}</WorkspaceSearchPreview>
    ) : (
      firewall
    )
  }
  if (editor?.startsWith('builder-gapps'))
    return (
      <ImageBuilderPreview
        mode='gapps'
        state={editor.slice('builder-gapps-'.length)}
      />
    )
  if (editor?.startsWith('builder-custom'))
    return (
      <ImageBuilderPreview
        mode='custom'
        state={editor.slice('builder-custom-'.length)}
      />
    )
  if (editor === 'ai-list') return <AiProvidersPreview view='list' />
  if (editor === 'ai-models') return <AiProvidersPreview view='models' />
  if (editor === 'ai-connection') return <AiProvidersPreview view='connection' />
  if (editor === 'ai-list-loading') return <AiProvidersPageSkeleton />
  if (editor === 'ai-models-loading') return <AiProviderEditPageSkeleton />
  if (editor === 'users-list') return <UsersListPreview />
  if (editor === 'groups-list') return <GroupsSettings initialGroups={[]} />
  if (editor === 'general' || editor === 'general-loading' || editor === 'general-member')
    return <GeneralSettingsPreview loading={editor === 'general-loading'} />
  if (editor === 'security' || editor === 'security-loading')
    return <SecuritySettingsPreview loading={editor === 'security-loading'} />
  if (editor === 'console-defaults' || editor === 'console-defaults-loading')
    return <ConsoleDefaultsPreview loading={editor === 'console-defaults-loading'} />
  if (editor === 'user' || editor === 'group') return <UserEditorPreview kind={editor} />
  if (editor === 'scheduler') return <ScheduledTasksPreview />
  if (editor === 'scheduler-loading') return <ScheduledTasksPageSkeleton />
  if (editor === 'service-docker' || editor === 'service-orchestrator')
    return <InfrastructureServicePreview serviceId={editor === 'service-docker' ? 'docker' : 'orchestrator'} />
  if (editor === 'service-ocr') return <OcrServiceSettingsPreview />
  if (editor === 'services' || editor === 'services-all') return <ServicesPreview all={editor === 'services-all'} />
  if (editor === 'features') return <FeaturesPreview />
  if (editor === 'features-loading') return <FeaturesPreview loading />
  if (editor === 'service-route-loading') return <ServicesPreview loading />
  if (editor === 'services-loading') return <ServicesPreview loading />
  if (editor === 'services-all-loading')
    return (
      <ServicesPreview
        all
        loading
      />
    )
  if (editor === 'operations') return <PlatformOperationsPreview />
  if (editor === 'runtime') return <RuntimeSettingsPreview />
  if (editor === 'runtime-loading') return <PlatformRuntimePageSkeleton />
  if (editor === 'app-resource') return <AppResourcePreview activity={<AppActivityPreview />} />
  if (editor === 'failed-run') return <AutomationRunPreview />
  if (editor === 'failed-run-large') return <AutomationRunPreview large />
  if (editor === 'app')
    return (
      <FeatureFlagsProvider manifest={appResourcePreviewFeatures}>
        <CreateAppPreview />
      </FeatureFlagsProvider>
    )
  return <SkeletonContractFixture Charts={ResourceChartsPreview} />
}
