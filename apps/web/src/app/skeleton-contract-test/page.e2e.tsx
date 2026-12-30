import { cookies } from 'next/headers'
import { notFound } from 'next/navigation'
import { MachineInventory } from '@/app/(protected)/(standard)/machines/(inventory)/machine-inventory'
import { MachineInventoryPreview } from '@/app/(protected)/(standard)/machines/(inventory)/machine-inventory-preview'
import { OperatorApksClient } from '@/features/applications/apks/pages/catalog/operator-client'
import { CreateAppPageLoading } from '@/features/applications/create/create-app-page-loading'
import { CreateAppPreview } from '@/features/applications/create/create-app-preview'
import { AppLoadingDisplayContext } from '@/features/applications/detail/app-loading-display-context'
import { AppPageSkeleton, AppProfilesPageSkeleton } from '@/features/applications/detail/app-page-skeleton'
import { AppResourcePreview } from '@/features/applications/detail/app-resource-preview'
import { appResourcePreviewFeatures } from '@/features/applications/detail/app-resource-preview-data'
import { inventoryPreviewExternal } from '@/features/applications/inventory/inventory-preview-data'
import { DeviceDetailShell, DeviceDetails } from '@/features/applications/pages/external-devices/device-detail-layout'
import {
  ExternalDetailConnection,
  ExternalDeviceAgent
} from '@/features/applications/pages/external-devices/device-detail-tools'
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
import { WorkflowTypeChooser } from '@/features/automations/automations-page/editor/workflow-type-chooser'
import { AutomationsListPage } from '@/features/automations/automations-page/list/automations-list-page'
import { AutomationRunPreview } from '@/features/automations/automations-page/traces/automation-run-preview'
import { AutomationTracesPage } from '@/features/automations/automations-page/traces/automation-traces-page'
import { AutomationTriggersPreview } from '@/features/automations/automations-page/triggers/automation-triggers-preview'
import { ActiveWorkflowRunsPage } from '@/features/automations/pages/active-workflow-runs/active-workflow-runs-page'
import { AllRunsContent, AllRunsLoading } from '@/features/automations/pages/active-workflow-runs/all-runs-content'
import { WebhooksPage, WebhooksPageSkeleton } from '@/features/automations/pages/webhooks/page'
import { WorkflowStepToolsProvider } from '@/features/automations/step-trial/workflow-step-tools-provider'
import { AddDeviceChooser } from '@/features/machines/add-device-chooser'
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
import {
  RuntimeVolumeDetailPreview,
  RuntimeVolumesPreview,
  type RuntimeVolumeDetailPreviewState,
  type RuntimeVolumesPreviewState
} from '@/features/platform/components/runtime-volumes-preview'
import { NetworkDetachPreview } from '@/features/platform/details/network-detach/network-detach-preview'
import { DockerOverviewLoading } from '@/features/platform/pages/docker-overview/page-loading'
import { EgressGatewaysPreview } from '@/features/platform/pages/egress-gateways/egress-gateways-preview'
import { FirewallPageClient } from '@/features/platform/pages/firewall/page-client'
import { FirewallPageLoading } from '@/features/platform/pages/firewall/page-loading'
import { ImageBuilderPreview } from '@/features/platform/pages/runtime-image-builder/image-builder-preview'
import { OrchestratorServiceSkeleton } from '@/features/platform/services/infrastructure-service-skeleton'
import { ServicesInventorySkeleton } from '@/features/platform/services/services-page-skeleton'
import {
  FeaturesPreview,
  OcrServiceSettingsPreview,
  ServicesPreview,
  InfrastructureServicePreview,
  servicesPreviewHealth,
  inventoryPreviewManifest,
  servicesPreviewManifest
} from '@/features/platform/services/services-preview'
import { SystemResourcesContent } from '@/features/platform/system/system-resources-content'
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
import {
  ScheduledTasksMachinesPreview,
  ScheduledTasksPreview
} from '@/features/settings/scheduled-tasks/scheduled-tasks-page/scheduled-tasks-preview'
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
import { ShortcutsPreview } from '@/features/shortcuts/shortcuts-preview'
import { VmInventoryPreview, type VmInventoryPreviewVariant } from '@/features/virtual-machines/admin/inventory-preview'
import { RawMachinesPreview } from '@/features/virtual-machines/admin/raw-machines-preview'
import { HostsPreview, type HostsPreviewVariant } from '@/features/virtual-machines/hosts/hosts-preview'
import { actionOk } from '@/shared/actions/action-result'
import { defaultWorkflowHistoryRetentionDays } from '@/shared/contracts/scheduled-task'
import { appResourceViews } from '@/shared/model/applications/app-resource-links'
import { readContainerResourceView } from '@/shared/model/container-resource-href'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { machineKinds, type MachineKindId } from '@/shared/model/machines/machine-kinds'
import { platformGridQueryFromSearchParams } from '@/shared/model/platform/platform-grid-search'
import { readVolumeResourceView } from '@/shared/model/platform/platform-resource-view'
import { defaultOrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import {
  parseSidebarCollapsed,
  shortcutsCollapsedCookie,
  sidebarCollapsedCookie
} from '@/shared/model/settings/sidebar-preference'
import { historyQueryFromSearchParams } from '@/shared/model/workflow-grid-query'
import { ActionFeedbackPreview } from '@/shared/testing/action-feedback-preview'
import { applicationPreview } from '@/shared/testing/application-preview'
import { previewWorkflow, previewWorkflowGridRow } from '@/shared/testing/automation-preview'
import { FeedbackPreview } from '@/shared/testing/feedback-preview'
import { FieldFeedbackPreview } from '@/shared/testing/field-feedback-preview'
import { ImmediateFeedbackPreview } from '@/shared/testing/immediate-feedback-preview'
import { PageFailurePreview } from '@/shared/testing/page-failure-preview'
import { previewFeature } from '@/shared/testing/preview-features'
import { ResourceNavigationPreview } from '@/shared/testing/resource-navigation-preview'
import { SearchMenuLogPreview } from '@/shared/testing/search-menu-log-preview'
import { BackupsPreview } from './backups-preview'
import { ConsolePlayerPreview } from './console-player-preview'
import { DeviceStagePreview } from './device-stage-preview'
import { InteractionPolishPreview } from './interaction-polish-preview'
import { containerWorkspacePreviews, isContainerWorkspacePreview } from './new-container-preview'
import {
  AppActivityPreview,
  AuditLogPreview,
  GeneralSettingsPreview,
  SecuritySettingsPreview,
  ConsoleDefaultsPreview,
  ResourceChartsPreview,
  UsersListPreview
} from './preview-compositions'
import { isRemoteDesktopPreview, remoteDesktopPreviews } from './remote-desktop-preview'
import { ReorderRefreshDisclosurePreview } from './reorder-refresh-disclosure-preview'
import { SecurityAuditPreview } from './security-audit-preview'
import { SkeletonContractFixture } from './skeleton-contract-fixture'
import { VmMachinePreview } from './vm-machine-preview'
import { VmMiniPlayerPreview } from './vm-mini-player-preview'
import { WorkspaceSearchPreview } from './workspace-search-preview'
import { isWorkspaceTemplatePreview, workspaceTemplatePreviews } from './workspace-templates-preview'

export const dynamic = 'force-dynamic'

/** What the `workflows=1` shell turns on; the rest stays off to keep its navigation short. */
const workflowsShellFeatures = new Set(['feature.docker', 'feature.android', 'feature.workflows'])

const virtualMachinesPreview: Record<string, 'ready' | 'outage'> = {
  'device-inventory-vm': 'ready',
  'device-inventory-every-kind': 'ready',
  'device-inventory-vm-outage': 'outage'
}

const everyKind = (Object.keys(machineKinds) as MachineKindId[]).toSorted(
  (left, right) => machineKinds[left].order - machineKinds[right].order
)

const consolePreviewStates = [
  'connected',
  'view-only',
  'automation',
  'automation-blocked',
  'stopped',
  'setup',
  'idle',
  'revoked',
  'boot',
  'drop',
  'failed'
] as const

const consolePreviewState = (value: string | undefined) =>
  consolePreviewStates.find(state => state === value) ?? 'connected'

export default async function SkeletonContractPage({
  searchParams
}: {
  searchParams: Promise<{
    editor?: string
    view?: string
    tab?: string
    recentApps?: string
    workflows?: string
    display?: string
    workflowName?: string
    type?: string
    state?: string
    abilities?: string
    host?: string
    icon?: string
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
        <AddDeviceChooser kinds={['android', 'external']} />
      </WorkspaceSearchPreview>
    )
  if (editor === 'workspace-search' || editor === 'workspace-search-baseline')
    return (
      <WorkspaceSearchPreview enabled={editor === 'workspace-search'}>
        <MachineInventoryPreview />
      </WorkspaceSearchPreview>
    )
  if (editor === 'apk-library-empty')
    return (
      <ConsoleShellPreview>
        <OperatorApksClient
          entries={[]}
          canCreate
          canUpload
          canPublish
        />
      </ConsoleShellPreview>
    )
  if (editor?.startsWith('backups-')) return <BackupsPreview state={editor.slice('backups-'.length)} />
  if (editor === 'action-feedback') return <ActionFeedbackPreview />
  if (editor === 'resource-navigation') return <ResourceNavigationPreview />
  if (editor === 'search-menu-log') return <SearchMenuLogPreview />
  if (editor === 'reorder-refresh-disclosure') return <ReorderRefreshDisclosurePreview />
  if (editor === 'immediate-feedback') return <ImmediateFeedbackPreview />
  if (editor === 'field-feedback') return <FieldFeedbackPreview />
  if (editor === 'interaction-polish') return <InteractionPolishPreview />
  if (editor === 'security-audit') return <SecurityAuditPreview />
  if (editor === 'console-player')
    return (
      <ConsolePlayerPreview
        state={consolePreviewState(params.view)}
        icon={params.icon}
        fullPage={display === 'full'}
      />
    )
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
        container={{
          value:
            editor === 'display-sessions'
              ? { id: 'preview-display-container', name: 'rebroid-display-sidecar' }
              : undefined
        }}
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
        sessions={{ value: [] }}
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
            <AppPageSkeleton
              activity={<AppActivityLoading />}
              view={appResourceViews.find(view => view === params.view)}
            />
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
  const previewShortcuts = async (empty = false, large = false) => (
    <ShortcutSidebar initialCollapsed={parseSidebarCollapsed((await cookies()).get(shortcutsCollapsedCookie)?.value)}>
      <ShortcutsPreview
        empty={empty}
        large={large}
      />
    </ShortcutSidebar>
  )
  if (editor === 'apps-shortcuts-empty' || editor === 'apps-shortcuts-saved' || editor === 'apps-shortcuts-large') {
    const large = editor === 'apps-shortcuts-large'
    return (
      <ConsoleShellPreview
        manifest={inventoryPreviewManifest}
        canEnrollExternalDevices
        enableQueries
        shortcuts={await previewShortcuts(editor === 'apps-shortcuts-empty', large)}
      >
        <MachineInventoryPreview />
      </ConsoleShellPreview>
    )
  }
  if (editor === 'device-inventory-loading')
    return (
      <ConsoleShellPreview
        manifest={inventoryPreviewManifest}
        canEnrollExternalDevices
      >
        <MachineInventory />
      </ConsoleShellPreview>
    )
  if (
    editor === 'device-inventory' ||
    editor === 'device-inventory-outage' ||
    editor === 'device-inventory-empty' ||
    editor === 'device-inventory-empty-partial' ||
    editor === 'device-inventory-snapshot' ||
    editor === 'device-inventory-vm' ||
    editor === 'device-inventory-every-kind' ||
    editor === 'device-inventory-vm-outage'
  )
    return (
      <ConsoleShellPreview
        manifest={inventoryPreviewManifest}
        canEnrollExternalDevices
        enableQueries={editor === 'device-inventory-snapshot'}
      >
        <MachineInventoryPreview
          empty={editor.startsWith('device-inventory-empty')}
          outage={editor === 'device-inventory-outage'}
          partial={editor === 'device-inventory-empty-partial'}
          snapshots={editor === 'device-inventory-snapshot'}
          virtualMachines={virtualMachinesPreview[editor] ?? 'hidden'}
          containers={editor === 'device-inventory-every-kind'}
          remoteDesktops={editor === 'device-inventory-every-kind'}
        />
      </ConsoleShellPreview>
    )
  if (editor === 'add-device' || editor === 'add-device-every-kind')
    return (
      <ConsoleShellPreview
        manifest={inventoryPreviewManifest}
        canEnrollExternalDevices
      >
        <AddDeviceChooser kinds={editor === 'add-device-every-kind' ? everyKind : ['android', 'external']} />
      </ConsoleShellPreview>
    )
  if (isContainerWorkspacePreview(editor))
    return (
      <ConsoleShellPreview manifest={inventoryPreviewManifest}>
        {containerWorkspacePreviews[editor]()}
      </ConsoleShellPreview>
    )
  if (isRemoteDesktopPreview(editor))
    return (
      <ConsoleShellPreview manifest={inventoryPreviewManifest}>{remoteDesktopPreviews[editor]()}</ConsoleShellPreview>
    )
  if (isWorkspaceTemplatePreview(editor))
    return (
      <ConsoleShellPreview manifest={inventoryPreviewManifest}>
        {workspaceTemplatePreviews[editor]()}
      </ConsoleShellPreview>
    )
  if (editor === 'external-device-workspace') {
    const device = inventoryPreviewExternal[0]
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
  if (editor === 'network-detach')
    return (
      <ConsoleShellPreview>
        <NetworkDetachPreview state={params.view === 'container' ? 'container' : 'network'} />
      </ConsoleShellPreview>
    )
  if (editor === 'volumes')
    return (
      <ConsoleShellPreview>
        <RuntimeVolumesPreview state={(params.view as RuntimeVolumesPreviewState | undefined) ?? 'normal'} />
      </ConsoleShellPreview>
    )
  if (editor === 'volume')
    return (
      <ConsoleShellPreview>
        <RuntimeVolumeDetailPreview
          state={(params.view as RuntimeVolumeDetailPreviewState | undefined) ?? 'measured'}
          view={readVolumeResourceView(params.tab)}
        />
      </ConsoleShellPreview>
    )
  if (editor === 'containers-large' || editor === 'workspace-search-containers') {
    const Shell = editor === 'workspace-search-containers' ? WorkspaceSearchPreview : ConsoleShellPreview
    const items = Array.from({ length: 240 }, (_, index) => {
      const shortId = (index + 1).toString(16).padStart(12, '0')
      return {
        hostId: 'local',
        hostName: 'This host',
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
          source={{
            value: {
              ok: true,
              data: {
                gridQuery: platformGridQueryFromSearchParams({}),
                grid: {
                  items,
                  hosts: [{ id: 'local', name: 'This host' }],
                  unavailableHosts: [],
                  orphanedCount: 0,
                  facets: {
                    states: ['running'],
                    projects: [],
                    applications: [],
                    images: ['local/worker:latest'],
                    networks: ['bridge'],
                    updates: []
                  }
                }
              }
            }
          }}
        />
      </Shell>
    )
  }
  if (editor === 'overview')
    return (
      <ConsoleShellPreview
        enableQueries
        shortcuts={await previewShortcuts()}
      >
        <PlatformOverviewPageClient
          ownerId='preview'
          administrator
          addDevice={{ href: '/machines/new', label: 'New machine' }}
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
            targetKind: 'managed',
            createdAt: '2026-11-12T12:30:00Z',
            status: 'queued'
          },
          {
            id: 'run-running',
            automationId: 'workflow-2',
            workflowName: 'Order sync',
            targetDeviceId: 'preview-app',
            targetKind: 'managed',
            createdAt: '2026-11-12T12:00:00Z',
            status: 'running'
          }
        ]}
        targets={[{ kind: 'managed', id: 'preview-app', name: 'Warehouse scanner' }]}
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
        <WorkflowEditorPreview
          canDraftFromPrompt
          unsupportedStep={params.state === 'unsupported-step'}
        />
      </ConsoleShellPreview>
    )
  if (editor === 'workflow-long') return <WorkflowEditorPreview long />
  if (editor === 'agent') return <AppResourcePreview agent />
  if (editor === 'workflow-create')
    return (
      <WorkflowEditorPreview
        creating
        type={params.type === 'virtual-machine' ? 'virtual-machine' : 'android'}
      />
    )
  if (editor === 'workflow-choose-type' || editor === 'workflow-choose-type-loading')
    return (
      <WorkflowTypeChooser
        types={['android', 'virtual-machine', 'container-workspace', 'docker']}
        loading={editor === 'workflow-choose-type-loading'}
      />
    )
  if (editor === 'workflow-loading') return <AutomationEditorPageSkeleton />
  if (editor === 'workflow-create-loading')
    return (
      <FeatureFlagsProvider manifest={servicesPreviewManifest(true)}>
        <AutomationCreatePageSkeleton types={['android', 'virtual-machine']} />
      </FeatureFlagsProvider>
    )
  if (editor === 'workflows')
    return (
      <FeatureFlagsProvider manifest={appResourcePreviewFeatures}>
        <AutomationsListPage
          machines={[
            { id: applicationPreview.id, name: applicationPreview.name, kind: 'managed' },
            { id: 'preview-phone', name: 'External lab phone', kind: 'external' },
            { kind: 'virtual-machine', hostId: 'lab', id: 'build-server', name: 'Build server', icon: 'debian' }
          ]}
          workflowHistoryRetention={actionOk({ retentionDays: defaultWorkflowHistoryRetentionDays, enabled: true })}
          automationsPage={{
            items: [
              {
                ...previewWorkflowGridRow,
                targetDeviceIds: [applicationPreview.id, 'preview-phone'],
                targetVirtualMachines: [],
                tags: [{ name: 'Inventory', color: '#2563eb' }],
                lastStatus: 'failed',
                lastRunAt: '2026-11-07T10:00:00Z',
                lastRunId: 'preview-run'
              },
              ...(params.state === 'types'
                ? [
                    {
                      ...previewWorkflowGridRow,
                      id: 'preview-machine-workflow',
                      name: 'Restart the build server',
                      stepCount: 3,
                      machineInputs: [{ key: 'machine', type: 'virtual-machine' as const }],
                      targetVirtualMachines: [{ hostId: 'lab', uuid: 'build-server' }],
                      lastStatus: 'success' as const,
                      lastRunAt: '2026-11-07T10:00:00Z',
                      lastRunId: 'machine-run'
                    }
                  ]
                : [])
            ],
            total: params.state === 'types' ? 2 : 1,
            page: 1,
            pageSize: 20,
            facets: { tags: [], targetDeviceIds: [applicationPreview.id] }
          }}
          gridQuery={{}}
          machineTypes={['android']}
        />
      </FeatureFlagsProvider>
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
  if (editor === 'workflows-loading')
    return (
      <FeatureFlagsProvider manifest={appResourcePreviewFeatures}>
        <AutomationsListPageSkeleton canManageHistoryRetention />
      </FeatureFlagsProvider>
    )
  if (editor === 'triggers-loading') return <AutomationTriggersPageSkeleton />
  if (editor === 'run-history-loading') return <AutomationTracesPageSkeleton />
  if (editor === 'overview-loading') return <PlatformOverviewPageSkeleton />
  if (editor === 'container-loading')
    return <RuntimeContainerDetailPageLoading view={readContainerResourceView(params.view)} />
  if (editor === 'image-loading') return <RuntimeImageDetailPageLoading />
  if (editor === 'network-loading') return <RuntimeNetworkDetailPageLoading />
  if (editor === 'activity') return <AuditLogPreview />
  if (editor === 'activity-loading') return <ActivityPageSkeleton />
  if (editor === 'display-sessions-loading') return <CastingPageLoading />
  if (editor === 'resources-loading')
    return (
      <FeatureFlagsProvider manifest={servicesPreviewManifest(true)}>
        <ServicesInventorySkeleton />
      </FeatureFlagsProvider>
    )
  if (editor === 'users-list-loading') return <UsersPageSkeleton />
  if (editor === 'groups-list-loading') return <GroupsPageSkeleton />
  if (editor === 'user-loading')
    return (
      <FeatureFlagsProvider manifest={servicesPreviewManifest(true)}>
        <UserEditPageSkeleton />
      </FeatureFlagsProvider>
    )
  if (editor === 'group-loading')
    return (
      <FeatureFlagsProvider manifest={servicesPreviewManifest(true)}>
        <GroupEditPageSkeleton />
      </FeatureFlagsProvider>
    )
  if (editor === 'ai-connection-loading') return <AiProviderEditPageSkeleton />

  if (editor === 'console-shell') {
    const requestCookies = await cookies()
    const allFeatures = servicesPreviewManifest(true)
    const workflowsShell = {
      ...allFeatures,
      features: allFeatures.features.filter(feature => workflowsShellFeatures.has(feature.key))
    }
    let manifest = workflows === '1' ? workflowsShell : undefined
    const everyFeature = params.view === 'all-features'
    if (everyFeature)
      manifest = {
        ...allFeatures,
        features: [...allFeatures.features, previewFeature('feature.external-devices', 'android-apps')]
      }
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
        canEnrollExternalDevices={everyFeature}
        manifest={manifest}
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
  if (editor?.startsWith('egress-gateways')) {
    const variant = editor.slice('egress-gateways-'.length)
    return (
      <ConsoleShellPreview manifest={servicesPreviewManifest(true)}>
        <EgressGatewaysPreview
          variant={
            variant === 'unavailable' || variant === 'empty' || variant === 'loading' || variant === 'attach-restart'
              ? variant
              : 'ready'
          }
        />
      </ConsoleShellPreview>
    )
  }
  if (editor === 'triggers') return <AutomationTriggersPreview machines={params.state === 'virtual-machines'} />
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
          policies={{ value: { ok: true, data: [applicationPreview] } }}
          initialSettings={defaultOrchestratorUiSettings.services.firewall}
          container={{
            value:
              editor === 'service-firewall'
                ? { id: 'preview-firewall-container', name: 'rebroid-firewall-agent' }
                : undefined
          }}
          health={{
            value:
              editor === 'service-firewall'
                ? servicesPreviewHealth.services.firewall
                : { ok: true, status: 'healthy', message: 'Network policy agent is responding.' }
          }}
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
  if (editor === 'ai-models') return <AiProvidersPreview view='provider' />
  if (editor === 'ai-connection') return <AiProvidersPreview view='provider' />
  if (editor === 'ai-list-loading') return <AiProvidersPageSkeleton />
  if (editor === 'ai-models-loading') return <AiProviderEditPageSkeleton />
  if (editor === 'users-list') return <UsersListPreview />
  if (editor === 'groups-list')
    return (
      <GroupsSettings
        initialGroups={[]}
        memberCounts={{}}
      />
    )
  if (editor === 'general' || editor === 'general-loading' || editor === 'general-member')
    return <GeneralSettingsPreview loading={editor === 'general-loading'} />
  if (editor === 'security' || editor === 'security-loading')
    return <SecuritySettingsPreview loading={editor === 'security-loading'} />
  if (editor === 'console-defaults' || editor === 'console-defaults-loading')
    return <ConsoleDefaultsPreview loading={editor === 'console-defaults-loading'} />
  if (editor === 'user' || editor === 'group') return <UserEditorPreview kind={editor} />
  if (editor === 'vm-raw-machines')
    return (
      <ConsoleShellPreview>
        <RawMachinesPreview />
      </ConsoleShellPreview>
    )
  if (editor === 'vm-machine' || editor === 'vm-machine-loading')
    return (
      <ConsoleShellPreview>
        <VmMachinePreview
          view={params.view}
          state={params.state}
          abilities={params.abilities}
          host={params.host}
          unowned={params.state === 'unowned'}
          loading={editor === 'vm-machine-loading'}
        />
      </ConsoleShellPreview>
    )
  if (editor === 'device-stage')
    return (
      <ConsoleShellPreview>
        <DeviceStagePreview view={params.view} />
      </ConsoleShellPreview>
    )
  if (editor === 'vm-mini-player') return <VmMiniPlayerPreview abilities={params.abilities} />
  if (editor?.startsWith('vm-inventory-'))
    return (
      <ConsoleShellPreview shortcuts={await previewShortcuts()}>
        <VmInventoryPreview variant={editor.slice('vm-inventory-'.length) as VmInventoryPreviewVariant} />
      </ConsoleShellPreview>
    )
  if (editor?.startsWith('vm-hosts-'))
    return (
      <ConsoleShellPreview>
        <HostsPreview variant={editor.slice('vm-hosts-'.length) as HostsPreviewVariant} />
      </ConsoleShellPreview>
    )
  if (editor === 'scheduler') return <ScheduledTasksPreview />
  if (editor === 'scheduler-machines') return <ScheduledTasksMachinesPreview />
  if (editor === 'scheduler-loading') return <ScheduledTasksPageSkeleton />
  if (editor === 'service-docker' || editor === 'service-orchestrator')
    return <InfrastructureServicePreview serviceId={editor === 'service-docker' ? 'docker' : 'orchestrator'} />
  if (editor === 'service-ocr') return <OcrServiceSettingsPreview />
  if (editor === 'services' || editor === 'services-all') return <ServicesPreview all={editor === 'services-all'} />
  if (editor === 'features') return <FeaturesPreview />
  if (editor === 'features-vm') return <FeaturesPreview noVmHost />
  if (editor === 'services-vm') return <ServicesPreview vmHosts />
  if (editor === 'features-loading') return <FeaturesPreview loading />
  if (editor === 'service-docker-loading') return <DockerOverviewLoading />
  if (editor === 'service-orchestrator-loading') return <OrchestratorServiceSkeleton />
  if (editor === 'services-loading') return <ServicesPreview loading />
  if (editor === 'services-all-loading')
    return (
      <ServicesPreview
        all
        loading
      />
    )
  if (editor === 'runtime') return <RuntimeSettingsPreview />
  if (editor === 'runtime-loading') return <PlatformRuntimePageSkeleton />
  if (editor === 'app-resource')
    return (
      <WorkflowStepToolsProvider>
        <AppResourcePreview activity={<AppActivityPreview />} />
      </WorkflowStepToolsProvider>
    )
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
