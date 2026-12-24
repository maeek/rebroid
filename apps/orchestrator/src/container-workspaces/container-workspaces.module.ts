import { Inject, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BrowserEventsModule } from '../browser-events/browser-events.module';
import {
  BROWSER_FEEDS,
  type BrowserFeed,
} from '../browser-events/contracts/browser-feed.port';
import { ManagedRuntimesModule } from '../docker/contracts/managed-runtimes.module';
import {
  MANAGED_RUNTIMES,
  type ManagedRuntimeOwner,
} from '../docker/contracts/managed-runtimes.port';
import { DockerModule } from '../docker/docker.module';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { HealthContributionsModule } from '../health/health-contributions.module';
import { MetricsModule } from '../metrics/metrics.module';
import {
  NETWORK_POLICY_TARGETS,
  type NetworkPolicyTargetsPort,
} from '../network-policy/contracts/network-policy-targets.port';
import { NetworkPolicyTargetsModule } from '../network-policy/network-policy-targets.module';
import { NetworkPolicyModule } from '../network-policy/network-policy.module';
import { OpenMachineLedgerModule } from '../open-machine-ledger/open-machine-ledger.module';
import {
  RAW_ROUTES,
  type RawRoutes,
} from '../raw-routes/contracts/raw-routes.port';
import { RawRoutesModule } from '../raw-routes/raw-routes.module';
import { SecurityAuditContributionsModule } from '../security-audit/security-audit-contributions.module';
import { StreamRelayModule } from '../stream-relay/stream-relay.module';
import { WorkspaceCatalogService } from './catalog/workspace-catalog.service';
import { ContainerWorkspaceOwnersController } from './controllers/container-workspace-owners.controller';
import { ContainerWorkspacesController } from './controllers/container-workspaces.controller';
import { ContainerWorkspaceFeed } from './feed/container-workspace-feed';
import { ContainerWorkspacesService } from './lifecycle/container-workspaces.service';
import { WorkspaceChanges } from './lifecycle/workspace-changes';
import { WorkspaceFeatureShutdownService } from './lifecycle/workspace-feature-shutdown.service';
import { WorkspaceQuotaService } from './lifecycle/workspace-quota.service';
import { WorkspaceStatus } from './lifecycle/workspace-status';
import { WorkspaceViews } from './lifecycle/workspace-views';
import { WorkspaceWatchService } from './lifecycle/workspace-watch.service';
import { ContainerWorkspace } from './persistence/container-workspace.entity';
import { ContainerWorkspacesRepository } from './persistence/container-workspaces.repository';
import { ContainerWorkspacesHealthContribution } from './platform/container-workspaces-health.contribution';
import { ContainerWorkspacesSecurityAuditContribution } from './platform/container-workspaces-security-audit.contribution';
import { WorkspacePolicyTargets } from './runtime/workspace-policy-targets';
import { WorkspaceRuntimeService } from './runtime/workspace-runtime.service';
import { WorkspaceStreamAccessClient } from './streams/workspace-stream-access.client';
import { WorkspaceStreamMetrics } from './streams/workspace-stream-metrics';
import { WorkspaceStreamRevocationController } from './streams/workspace-stream-revocation.controller';
import { registerWorkspaceStreamRoutes } from './streams/workspace-stream-routes';
import { WorkspaceStreamTargets } from './streams/workspace-stream-targets';
import { WorkspaceStreamTokens } from './streams/workspace-stream-tokens';
import { WorkspaceStreamsController } from './streams/workspace-streams.controller';
import { WorkspaceStreamsService } from './streams/workspace-streams.service';

/** Containers with a desktop or an app, behind `feature.container-workspaces`. */
@Module({
  imports: [
    BrowserEventsModule,
    DockerModule,
    FeatureFlagsModule,
    HealthContributionsModule,
    ManagedRuntimesModule,
    MetricsModule,
    NetworkPolicyModule,
    NetworkPolicyTargetsModule,
    OpenMachineLedgerModule,
    RawRoutesModule,
    SecurityAuditContributionsModule,
    StreamRelayModule,
    TypeOrmModule.forFeature([ContainerWorkspace]),
  ],
  controllers: [
    ContainerWorkspacesController,
    ContainerWorkspaceOwnersController,
    WorkspaceStreamsController,
    WorkspaceStreamRevocationController,
  ],
  providers: [
    ContainerWorkspacesRepository,
    WorkspaceStatus,
    WorkspaceViews,
    WorkspaceChanges,
    WorkspaceQuotaService,
    WorkspaceRuntimeService,
    WorkspacePolicyTargets,
    WorkspaceCatalogService,
    ContainerWorkspacesService,
    WorkspaceWatchService,
    WorkspaceFeatureShutdownService,
    ContainerWorkspaceFeed,
    ContainerWorkspacesHealthContribution,
    ContainerWorkspacesSecurityAuditContribution,
    WorkspaceStreamMetrics,
    WorkspaceStreamAccessClient,
    WorkspaceStreamTargets,
    WorkspaceStreamTokens,
    WorkspaceStreamsService,
  ],
})
export class ContainerWorkspacesModule {
  constructor(
    @Inject(BROWSER_FEEDS) feeds: BrowserFeed[],
    @Inject(MANAGED_RUNTIMES) runtimes: ManagedRuntimeOwner[],
    @Inject(NETWORK_POLICY_TARGETS) policies: NetworkPolicyTargetsPort[],
    @Inject(RAW_ROUTES) routes: RawRoutes[],
    feed: ContainerWorkspaceFeed,
    workspaces: ContainerWorkspacesRepository,
    targets: WorkspacePolicyTargets,
    streams: WorkspaceStreamsService,
  ) {
    feeds.push(feed);
    runtimes.push(workspaces);
    policies.push(targets);
    routes.push((fastify) => registerWorkspaceStreamRoutes(fastify, streams));
  }
}
