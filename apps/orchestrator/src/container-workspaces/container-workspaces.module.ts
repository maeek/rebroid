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
import {
  NETWORK_POLICY_TARGETS,
  type NetworkPolicyTargetsPort,
} from '../network-policy/contracts/network-policy-targets.port';
import { NetworkPolicyTargetsModule } from '../network-policy/network-policy-targets.module';
import { NetworkPolicyModule } from '../network-policy/network-policy.module';
import { OpenMachineLedgerModule } from '../open-machine-ledger/open-machine-ledger.module';
import { SecurityAuditContributionsModule } from '../security-audit/security-audit-contributions.module';
import { StreamRelayModule } from '../stream-relay/stream-relay.module';
import { WorkspaceCatalogService } from './catalog/workspace-catalog.service';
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

/** Containers with a desktop or an app, behind `feature.container-workspaces`. */
@Module({
  imports: [
    BrowserEventsModule,
    DockerModule,
    FeatureFlagsModule,
    HealthContributionsModule,
    ManagedRuntimesModule,
    NetworkPolicyModule,
    NetworkPolicyTargetsModule,
    OpenMachineLedgerModule,
    SecurityAuditContributionsModule,
    StreamRelayModule,
    TypeOrmModule.forFeature([ContainerWorkspace]),
  ],
  controllers: [ContainerWorkspacesController],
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
  ],
})
export class ContainerWorkspacesModule {
  constructor(
    @Inject(BROWSER_FEEDS) feeds: BrowserFeed[],
    @Inject(MANAGED_RUNTIMES) runtimes: ManagedRuntimeOwner[],
    @Inject(NETWORK_POLICY_TARGETS) policies: NetworkPolicyTargetsPort[],
    feed: ContainerWorkspaceFeed,
    workspaces: ContainerWorkspacesRepository,
    targets: WorkspacePolicyTargets,
  ) {
    feeds.push(feed);
    runtimes.push(workspaces);
    policies.push(targets);
  }
}
