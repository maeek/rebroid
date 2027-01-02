import { Inject, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { browserCredentials } from '../browser-access/browser-credentials';
import {
  BROWSER_FEEDS,
  type BrowserFeed,
} from '../browser-events/contracts/browser-feed.port';
import { BrowserEventsModule } from '../browser-events/browser-events.module';
import { registerSessionWebSocket } from '../console-sessions/session-websocket';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { HealthContributionsModule } from '../health/health-contributions.module';
import { HostMetricsModule } from '../host-metrics/host-metrics.module';
import { JobLogModule } from '../job-log/job-log.module';
import { LibvirtModule } from '../libvirt/libvirt.module';
import {
  MACHINE_DEFINITIONS,
  type MachineDefinitions,
} from '../machine-definitions/contracts/machine-definitions.port';
import { MachineDefinitionsModule } from '../machine-definitions/machine-definitions.module';
import { MetricsModule } from '../metrics/metrics.module';
import { OpenMachineLedgerModule } from '../open-machine-ledger/open-machine-ledger.module';
import { ZonesModule } from '../zones/zones.module';
import {
  RAW_ROUTES,
  type RawRoutes,
} from '../raw-routes/contracts/raw-routes.port';
import { RawRoutesModule } from '../raw-routes/raw-routes.module';
import { SavedSignInsModule } from '../saved-sign-ins/saved-sign-ins.module';
import { SecurityAuditContributionsModule } from '../security-audit/security-audit-contributions.module';
import { StreamRelayModule } from '../stream-relay/stream-relay.module';
import { ScheduledTaskActionsModule } from '../scheduled-tasks/scheduled-task-actions.module';
import { WorkflowTargetsModule } from '../workflow-targets/workflow-targets.module';
import { ActivityOutboxSender } from './activity/activity-outbox.sender';
import { MachineActivityRecorder } from './activity/machine-activity.recorder';
import { ConsoleAutomationService } from './console/automation/console-automation.service';
import { ConsoleAutomationState } from './console/automation/console-automation-state';
import { MachineConnectionsService } from './console/connections/machine-connections.service';
import { RdpAccessService } from './console/rdp/rdp-access.service';
import { VmConsoleService } from './console/vm-console.service';
import { VM_CONSOLE_AUTOMATION } from './contracts/vm-console-automation.port';
import {
  SETUP_STATE,
  type SetupState,
} from '../setup-state/contracts/setup-state.port';
import { SetupStateModule } from '../setup-state/setup-state.module';
import { ConsoleAuthorizationClient } from './console/sessions/console-authorization.client';
import { ConsoleMetrics } from './console/sessions/console-metrics';
import { consoleSessionsPath } from './console/sessions/console-session';
import { ConsoleSessionService } from './console/sessions/console-session.service';
import { MachineConnectionFilesController } from './controllers/machine-connection-files.controller';
import { MachineConnectionsController } from './controllers/machine-connections.controller';
import { MachineDefinitionController } from './controllers/machine-definition.controller';
import { MachineDefinitionService } from './definition/machine-definition.service';
import { MachineInsightsController } from './controllers/machine-insights.controller';
import { MachineInsightsService } from './insights/machine-insights.service';
import { PulseHistoryService } from './pulses/pulse-history.service';
import { MachineSnapshotsController } from './controllers/machine-snapshots.controller';
import { MachineSnapshotsService } from './snapshots/machine-snapshots.service';
import { MachineActionsController } from './controllers/machine-actions.controller';
import { MachineOwnersController } from './controllers/machine-owners.controller';
import { StoragePoolActionsController } from './controllers/storage-pool-actions.controller';
import { StoragePoolCreateController } from './controllers/storage-pool-create.controller';
import { HostInventoryController } from './controllers/host-inventory.controller';
import { NetworkActionsController } from './controllers/network-actions.controller';
import { MachineStorageController } from './controllers/machine-storage.controller';
import { MachineTuningController } from './controllers/machine-tuning.controller';
import { NetworkConfigController } from './controllers/network-config.controller';
import { NetworkConfigService } from './networks/network-config.service';
import { MachineStorageService } from './storage/machine-storage.service';
import { MachineTuningService } from './tuning/machine-tuning.service';
import { NetworkActionsService } from './lifecycle/network-actions.service';
import { HostsController } from './controllers/hosts.controller';
import { VmConsoleController } from './controllers/vm-console.controller';
import { VmConsoleRdpController } from './controllers/vm-console-rdp.controller';
import { VmConsoleRevocationController } from './controllers/vm-console-revocation.controller';
import { VmConsoleSessionsController } from './controllers/vm-console-sessions.controller';
import { MachinesController } from './controllers/machines.controller';
import { VirtualMachineSetupStateService } from './hosts/virtual-machine-setup-state.service';
import { VirtualMachinesSecurityAuditContribution } from './hosts/virtual-machines-security-audit.contribution';
import { VirtualMachinesHealthContribution } from './hosts/virtual-machines-health.contribution';
import { InventoryReadModel } from './inventory/inventory-read-model.service';
import { MACHINE_OWNERSHIP } from './inventory/machine-ownership';
import { MACHINE_ACTION_JOURNAL } from './lifecycle/machine-actions';
import { HostChangeRunner } from './lifecycle/host-change-runner';
import { MachineClaims } from './lifecycle/machine-claims.service';
import { VirtualMachinePowerScheduledTaskActions } from './lifecycle/virtual-machine-power-scheduled-task-actions';
import { VirtualMachineLifecycleService } from './lifecycle/virtual-machine-lifecycle.service';
import { StoragePoolLifecycleService } from './lifecycle/storage-pool-lifecycle.service';
import { MachineMetadataService } from './metadata/machine-metadata.service';
import { MachineMetadataStore } from './metadata/machine-metadata.store';
import { VirtualMachinesScheduledTaskActions } from './metadata/virtual-machines-scheduled-task-actions';
import { ActivityOutboxRow } from './persistence/activity-outbox.entity';
import { ActivityOutboxRepository } from './persistence/activity-outbox.repository';
import { MachineClaim } from './persistence/machine-claim.entity';
import { MachineClaimRepository } from './persistence/machine-claim.repository';
import { MachineMetricsService } from './metrics/machine-metrics.service';
import { MachineMetadata } from './persistence/machine-metadata.entity';
import { MachineMetadataRepository } from './persistence/machine-metadata.repository';
import { VolumeUploadAuthorizationService } from './transfer/volume-upload-authorization.service';
import { registerVolumeUploadRoutes } from './transfer/volume-upload-routes';
import { VirtualMachineWorkflowTargetProvider } from './workflows/virtual-machine-workflow-target.provider';
import { VirtualMachineFeed } from './stream/virtual-machine-feed';

import {
  MachineGuestToolsController,
  PoolGuestToolsController,
} from './controllers/guest-tools.controller';
import { GuestToolsDownloadService } from './guest-tools/guest-tools-download.service';
import { GuestToolsService } from './guest-tools/guest-tools.service';
import { GuestToolsImage } from './persistence/guest-tools-image.entity';
import { GuestToolsImageRepository } from './persistence/guest-tools-image.repository';
import { MachineTemplate } from './persistence/machine-template.entity';
import { MachineTemplateRepository } from './persistence/machine-template.repository';
import { MachineTemplatesService } from './provisioning/machine-templates.service';
import { MachineProvisioningService } from './provisioning/machine-provisioning.service';
import { MachineProvisioningController } from './controllers/machine-provisioning.controller';
import { MachineTemplatesController } from './controllers/machine-templates.controller';
import { VirtualMachineDefinitions } from './hosts/virtual-machine-definitions';
import { VirtualMachinesFeatureSupportService } from './hosts/virtual-machines-feature-support.service';
/** Virtual machines on libvirt hosts, behind `feature.virtual-machines`. */
@Module({
  imports: [
    SetupStateModule,
    JobLogModule,
    LibvirtModule,
    BrowserEventsModule,
    HealthContributionsModule,
    HostMetricsModule,
    FeatureFlagsModule,
    MachineDefinitionsModule,
    MetricsModule,
    ScheduledTaskActionsModule,
    OpenMachineLedgerModule,
    ZonesModule,
    RawRoutesModule,
    SavedSignInsModule,
    SecurityAuditContributionsModule,
    StreamRelayModule,
    WorkflowTargetsModule,
    TypeOrmModule.forFeature([
      MachineMetadata,
      MachineTemplate,
      GuestToolsImage,
      MachineClaim,
      ActivityOutboxRow,
    ]),
  ],
  controllers: [
    HostsController,
    MachinesController,
    MachineActionsController,
    MachineDefinitionController,
    MachineInsightsController,
    MachineSnapshotsController,
    VmConsoleController,
    VmConsoleRdpController,
    MachineConnectionFilesController,
    MachineConnectionsController,
    MachineOwnersController,
    HostInventoryController,
    NetworkActionsController,
    NetworkConfigController,
    MachineTuningController,
    MachineStorageController,
    VmConsoleSessionsController,
    VmConsoleRevocationController,
    StoragePoolActionsController,
    StoragePoolCreateController,
    MachineProvisioningController,
    MachineTemplatesController,
    MachineGuestToolsController,
    PoolGuestToolsController,
  ],
  providers: [
    VirtualMachinesHealthContribution,
    VirtualMachinesSecurityAuditContribution,
    VirtualMachinesFeatureSupportService,
    MachineMetadataRepository,
    MachineMetadataStore,
    { provide: MACHINE_OWNERSHIP, useExisting: MachineMetadataStore },
    MachineMetadataService,
    VirtualMachinesScheduledTaskActions,
    InventoryReadModel,
    MachineClaimRepository,
    MachineClaims,
    ActivityOutboxRepository,
    ActivityOutboxSender,
    MachineActivityRecorder,
    { provide: MACHINE_ACTION_JOURNAL, useExisting: MachineActivityRecorder },
    HostChangeRunner,
    VirtualMachineLifecycleService,
    StoragePoolLifecycleService,
    VolumeUploadAuthorizationService,
    NetworkActionsService,
    NetworkConfigService,
    MachineTuningService,
    MachineStorageService,
    VmConsoleService,
    MachineDefinitionService,
    MachineInsightsService,
    PulseHistoryService,
    MachineMetricsService,
    MachineSnapshotsService,
    MachineTemplateRepository,
    GuestToolsImageRepository,
    GuestToolsService,
    GuestToolsDownloadService,
    MachineTemplatesService,
    MachineProvisioningService,
    VirtualMachinePowerScheduledTaskActions,
    VirtualMachineWorkflowTargetProvider,
    VirtualMachineFeed,
    RdpAccessService,
    MachineConnectionsService,
    ConsoleAuthorizationClient,
    ConsoleMetrics,
    ConsoleSessionService,
    ConsoleAutomationState,
    ConsoleAutomationService,
    { provide: VM_CONSOLE_AUTOMATION, useExisting: ConsoleAutomationService },
    VirtualMachineSetupStateService,
    VirtualMachineDefinitions,
  ],
})
export class VirtualMachinesModule {
  constructor(
    @Inject(RAW_ROUTES) routes: RawRoutes[],
    @Inject(BROWSER_FEEDS) feeds: BrowserFeed[],
    @Inject(SETUP_STATE) setup: SetupState[],
    @Inject(MACHINE_DEFINITIONS) definitions: MachineDefinitions[],
    ownDefinitions: VirtualMachineDefinitions,
    feed: VirtualMachineFeed,
    state: VirtualMachineSetupStateService,
    consoles: ConsoleSessionService,
    authorization: VolumeUploadAuthorizationService,
    pools: StoragePoolLifecycleService,
    features: FeatureFlagsService,
  ) {
    feeds.push(feed);
    setup.push(() => state.count());
    definitions.push(ownDefinitions);
    routes.push(
      (fastify) =>
        registerSessionWebSocket(
          fastify,
          consoleSessionsPath,
          browserCredentials,
          consoles,
        ),
      (fastify) =>
        registerVolumeUploadRoutes(fastify, { features, authorization, pools }),
    );
  }
}
