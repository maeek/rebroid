import { Inject, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BrowserEventsModule } from '../browser-events/browser-events.module';
import {
  BROWSER_FEEDS,
  type BrowserFeed,
} from '../browser-events/contracts/browser-feed.port';
import {
  LOCAL_ENGINE,
  type LocalEnginePort,
} from '../docker/contracts/local-engine.port';
import { ManagedRuntimesModule } from '../docker/contracts/managed-runtimes.module';
import {
  MANAGED_RUNTIMES,
  type ManagedRuntimeOwner,
} from '../docker/contracts/managed-runtimes.port';
import { DockerModule } from '../docker/docker.module';
import { EgressGatewaysModule } from '../egress-gateways/egress-gateways.module';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { HealthContributionsModule } from '../health/health-contributions.module';
import { MetricsModule } from '../metrics/metrics.module';
import {
  NETWORK_POLICY_TARGETS,
  type NetworkPolicyTargetsPort,
} from '../network-policy/contracts/network-policy-targets.port';
import { NetworkPolicyTargetsModule } from '../network-policy/network-policy-targets.module';
import { NetworkPolicyModule } from '../network-policy/network-policy.module';
import { OpenMachineLedgerModule } from '../open-machine-ledger/open-machine-ledger.module';
import { ZonesModule } from '../zones/zones.module';
import {
  RAW_ROUTES,
  type RawRoutes,
} from '../raw-routes/contracts/raw-routes.port';
import { RawRoutesModule } from '../raw-routes/raw-routes.module';
import {
  RESTORE_MACHINES,
  type RestoreMachines,
} from '../restore-machines/contracts/restore-machines.port';
import { RestoreMachinesModule } from '../restore-machines/restore-machines.module';
import { ScheduledTaskActionsModule } from '../scheduled-tasks/scheduled-task-actions.module';
import { SecurityAuditContributionsModule } from '../security-audit/security-audit-contributions.module';
import {
  SETUP_STATE,
  type SetupState,
} from '../setup-state/contracts/setup-state.port';
import { SetupStateModule } from '../setup-state/setup-state.module';
import { StreamRelayModule } from '../stream-relay/stream-relay.module';
import { WorkflowTargetsModule } from '../workflow-targets/workflow-targets.module';
import { OfferedImages } from './catalog/offered-images.service';
import { WorkspaceCatalogService } from './catalog/workspace-catalog.service';
import { ContainerWorkspaceOwnersController } from './controllers/container-workspace-owners.controller';
import { ContainerWorkspacesController } from './controllers/container-workspaces.controller';
import { WorkspaceRegistriesController } from './controllers/workspace-registries.controller';
import { WorkspaceTemplatesController } from './controllers/workspace-templates.controller';
import { ContainerWorkspaceFeed } from './feed/container-workspace-feed';
import { WorkspaceFilesController } from './files/workspace-files.controller';
import { WorkspaceFilesService } from './files/workspace-files.service';
import { WorkspaceScreenshotsService } from './files/workspace-screenshots.service';
import { ContainerWorkspacesService } from './lifecycle/container-workspaces.service';
import { WorkspaceChanges } from './lifecycle/workspace-changes';
import { WorkspaceEgressRoutesService } from './lifecycle/workspace-egress-routes.service';
import { WorkspaceFeatureShutdownService } from './lifecycle/workspace-feature-shutdown.service';
import { WorkspaceQuotaService } from './lifecycle/workspace-quota.service';
import { WorkspaceStatus } from './lifecycle/workspace-status';
import { WorkspaceViews } from './lifecycle/workspace-views';
import { WorkspaceWatchService } from './lifecycle/workspace-watch.service';
import { ContainerWorkspacesScheduledTaskActions } from './maintenance/container-workspaces-scheduled-task-actions';
import { WorkspaceImageMaintenance } from './maintenance/workspace-image-maintenance.service';
import { WorkspaceImagesInUse } from './maintenance/workspace-images-in-use';
import { ContainerWorkspace } from './persistence/container-workspace.entity';
import { ContainerWorkspacesRepository } from './persistence/container-workspaces.repository';
import { WorkspaceRegistriesRepository } from './persistence/workspace-registries.repository';
import { WorkspaceRegistryRow } from './persistence/workspace-registry.entity';
import { WorkspaceTemplate } from './persistence/workspace-template.entity';
import { WorkspaceTemplatesRepository } from './persistence/workspace-templates.repository';
import { ContainerWorkspacesHealthContribution } from './platform/container-workspaces-health.contribution';
import { ContainerWorkspacesRestoreMachines } from './platform/container-workspaces-restore-machines';
import { ContainerWorkspacesSecurityAuditContribution } from './platform/container-workspaces-security-audit.contribution';
import { WorkspaceRegistriesService } from './registries/workspace-registries.service';
import { WorkspacePolicyTargets } from './runtime/workspace-policy-targets';
import { WorkspaceRuntimeService } from './runtime/workspace-runtime.service';
import { WorkspaceScreenHolds } from './streams/workspace-screen-holds';
import { WorkspaceStreamAccessClient } from './streams/workspace-stream-access.client';
import { WorkspaceStreamMetrics } from './streams/workspace-stream-metrics';
import { WorkspaceStreamRevocationController } from './streams/workspace-stream-revocation.controller';
import { registerWorkspaceStreamRoutes } from './streams/workspace-stream-routes';
import { WorkspaceStreamTargets } from './streams/workspace-stream-targets';
import { WorkspaceStreamTokens } from './streams/workspace-stream-tokens';
import { WorkspaceStreamsController } from './streams/workspace-streams.controller';
import { WorkspaceStreamsService } from './streams/workspace-streams.service';
import { WorkspaceStartPlans } from './templates/workspace-start-plans.service';
import { WorkspaceTemplateRules } from './templates/workspace-template-rules.service';
import { WorkspaceTemplatesService } from './templates/workspace-templates.service';
import { ContainerWorkspaceWorkflowTargetProvider } from './workflows/container-workspace-workflow-target.provider';
import { CONTAINER_WORKSPACES_FEATURE } from './workspace-kind';

/** Containers with a desktop or an app, behind `feature.container-workspaces`. */
@Module({
  imports: [
    BrowserEventsModule,
    DockerModule,
    EgressGatewaysModule,
    FeatureFlagsModule,
    HealthContributionsModule,
    ManagedRuntimesModule,
    MetricsModule,
    NetworkPolicyModule,
    NetworkPolicyTargetsModule,
    OpenMachineLedgerModule,
    ZonesModule,
    RawRoutesModule,
    RestoreMachinesModule,
    ScheduledTaskActionsModule,
    SecurityAuditContributionsModule,
    SetupStateModule,
    StreamRelayModule,
    WorkflowTargetsModule,
    TypeOrmModule.forFeature([
      ContainerWorkspace,
      WorkspaceRegistryRow,
      WorkspaceTemplate,
    ]),
  ],
  controllers: [
    // Before the one whose `:id` would take their paths.
    WorkspaceRegistriesController,
    WorkspaceTemplatesController,
    ContainerWorkspacesController,
    WorkspaceFilesController,
    ContainerWorkspaceOwnersController,
    WorkspaceStreamsController,
    WorkspaceStreamRevocationController,
  ],
  providers: [
    ContainerWorkspacesRepository,
    WorkspaceTemplatesRepository,
    WorkspaceRegistriesRepository,
    OfferedImages,
    WorkspaceRegistriesService,
    WorkspaceStatus,
    WorkspaceViews,
    WorkspaceChanges,
    WorkspaceQuotaService,
    WorkspaceRuntimeService,
    WorkspacePolicyTargets,
    WorkspaceCatalogService,
    WorkspaceTemplateRules,
    WorkspaceStartPlans,
    WorkspaceTemplatesService,
    ContainerWorkspacesService,
    WorkspaceEgressRoutesService,
    WorkspaceWatchService,
    WorkspaceFeatureShutdownService,
    WorkspaceImagesInUse,
    WorkspaceImageMaintenance,
    ContainerWorkspacesScheduledTaskActions,
    ContainerWorkspaceFeed,
    ContainerWorkspacesHealthContribution,
    ContainerWorkspacesRestoreMachines,
    ContainerWorkspacesSecurityAuditContribution,
    WorkspaceStreamMetrics,
    WorkspaceStreamAccessClient,
    WorkspaceStreamTargets,
    WorkspaceStreamTokens,
    WorkspaceScreenHolds,
    WorkspaceStreamsService,
    WorkspaceFilesService,
    WorkspaceScreenshotsService,
    ContainerWorkspaceWorkflowTargetProvider,
  ],
})
export class ContainerWorkspacesModule {
  constructor(
    @Inject(BROWSER_FEEDS) feeds: BrowserFeed[],
    @Inject(MANAGED_RUNTIMES) runtimes: ManagedRuntimeOwner[],
    @Inject(NETWORK_POLICY_TARGETS) policies: NetworkPolicyTargetsPort[],
    @Inject(RAW_ROUTES) routes: RawRoutes[],
    @Inject(RESTORE_MACHINES) restoreMachines: RestoreMachines[],
    @Inject(SETUP_STATE) setup: SetupState[],
    feed: ContainerWorkspaceFeed,
    workspaces: ContainerWorkspacesRepository,
    templates: WorkspaceTemplatesRepository,
    registries: WorkspaceRegistriesRepository,
    images: WorkspaceImagesInUse,
    targets: WorkspacePolicyTargets,
    streams: WorkspaceStreamsService,
    restored: ContainerWorkspacesRestoreMachines,
    features: FeatureFlagsService,
    @Inject(LOCAL_ENGINE) localEngine: LocalEnginePort,
  ) {
    // They run on the engine of this server, so Docker through an agent is not enough.
    features.registerSupportProbe({
      features: [CONTAINER_WORKSPACES_FEATURE],
      probe: () => localEngine.requirement(),
    });
    feeds.push(feed);
    runtimes.push({
      kind: workspaces.kind,
      findExistingIds: (ids) => workspaces.findExistingIds(ids),
      imagesInUse: () => images.all(),
    });
    policies.push(targets);
    restoreMachines.push(restored);
    setup.push(async () => ({
      container: await workspaces.count(),
      'container template': await templates.count(),
      'container image registry': registries.list().length,
    }));
    routes.push((fastify) => registerWorkspaceStreamRoutes(fastify, streams));
  }
}
