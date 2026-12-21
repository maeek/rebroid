import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { MetricsModule } from '../metrics/metrics.module';
import { HostConnectionHooks } from './connection/host-connection-hooks';
import {
  defaultHostTransports,
  LIBVIRT_HOST_TRANSPORTS,
} from './connection/host-transport';
import { LibvirtMetrics } from './connection/libvirt-metrics';
import { LIBVIRT_CONSOLE } from './contracts/libvirt-console.port';
import { LIBVIRT_HOSTS } from './contracts/libvirt-hosts.port';
import { LIBVIRT_INVENTORY_EVENTS } from './contracts/libvirt-inventory-events.port';
import { LIBVIRT_INVENTORY } from './contracts/libvirt-inventory.port';
import { LIBVIRT_MACHINE_DEFINITION } from './contracts/libvirt-machine-definition';
import { LIBVIRT_MACHINE_INSIGHTS } from './contracts/libvirt-machine-insights';
import { LIBVIRT_MACHINE_SNAPSHOTS } from './contracts/libvirt-machine-snapshots';
import { LIBVIRT_MACHINE_LIFECYCLE } from './contracts/libvirt-machine-lifecycle.port';
import { LIBVIRT_STORAGE_POOL_LIFECYCLE } from './contracts/libvirt-storage-pool-lifecycle.port';
import { LIBVIRT_MACHINE_PROVISIONING } from './contracts/libvirt-machine-provisioning';
import { LIBVIRT_NETWORK_LIFECYCLE } from './contracts/libvirt-network-lifecycle.port';
import { LIBVIRT_MACHINE_STORAGE } from './contracts/libvirt-machine-storage';
import { LIBVIRT_MACHINE_TUNING } from './contracts/libvirt-machine-tuning';
import {
  LIBVIRT_NETWORK_CONFIG,
  LIBVIRT_NETWORK_CONFIG_XML,
} from './contracts/libvirt-network-config';
import { LibvirtConsoleService } from './console/libvirt-console.service';
import { SshConsoleSessions } from './console/ssh-console-sessions';
import { LibvirtInventoryEvents } from './events/libvirt-inventory-events.service';
import { HostKeyPins } from './hosts/host-key-pins';
import { HostPrivateKeys } from './hosts/host-private-keys';
import { LibvirtHostRegistry } from './hosts/libvirt-host-registry.service';
import { LibvirtInventoryService } from './inventory/libvirt-inventory.service';
import { LibvirtMachineDefinitionService } from './definition/libvirt-machine-definition.service';
import { LibvirtMachineInsightsService } from './insights/libvirt-machine-insights.service';
import { LibvirtMachineSnapshotsService } from './snapshots/libvirt-machine-snapshots.service';
import { LibvirtMachineLifecycleService } from './lifecycle/libvirt-machine-lifecycle.service';
import { LibvirtStoragePoolLifecycleService } from './lifecycle/libvirt-storage-pool-lifecycle.service';
import { LibvirtMachineProvisioningService } from './provisioning/libvirt-machine-provisioning.service';
import { LibvirtNetworkLifecycleService } from './lifecycle/libvirt-network-lifecycle.service';
import { LibvirtNetworkConfigService } from './networks/libvirt-network-config.service';
import { LibvirtNetworkConfigXmlService } from './networks/libvirt-network-config-xml.service';
import { LibvirtMachineStorageService } from './storage/libvirt-machine-storage.service';
import { LibvirtMachineTuningService } from './tuning/libvirt-machine-tuning.service';
import { LibvirtHostsRepository } from './persistence/libvirt-hosts.repository';
import { LibvirtPersistenceModule } from './persistence/libvirt-persistence.module';

/**
 * The adapter between Rebroid and libvirt hosts. Other modules use `LIBVIRT_HOSTS`
 * and the contracts folder; everything else here is internal.
 */
@Module({
  imports: [FeatureFlagsModule, MetricsModule, LibvirtPersistenceModule],
  providers: [
    HostConnectionHooks,
    LibvirtMetrics,
    HostPrivateKeys,
    HostKeyPins,
    LibvirtHostRegistry,
    { provide: LIBVIRT_HOSTS, useExisting: LibvirtHostRegistry },
    LibvirtInventoryEvents,
    { provide: LIBVIRT_INVENTORY_EVENTS, useExisting: LibvirtInventoryEvents },
    LibvirtInventoryService,
    { provide: LIBVIRT_INVENTORY, useExisting: LibvirtInventoryService },
    {
      provide: SshConsoleSessions,
      inject: [LibvirtHostRegistry, LibvirtMetrics],
      useFactory: (registry: LibvirtHostRegistry, metrics: LibvirtMetrics) =>
        new SshConsoleSessions(registry, metrics),
    },
    LibvirtConsoleService,
    { provide: LIBVIRT_CONSOLE, useExisting: LibvirtConsoleService },
    LibvirtMachineLifecycleService,
    {
      provide: LIBVIRT_MACHINE_LIFECYCLE,
      useExisting: LibvirtMachineLifecycleService,
    },
    LibvirtMachineDefinitionService,
    {
      provide: LIBVIRT_MACHINE_DEFINITION,
      useExisting: LibvirtMachineDefinitionService,
    },
    LibvirtMachineInsightsService,
    LibvirtMachineSnapshotsService,
    {
      provide: LIBVIRT_MACHINE_SNAPSHOTS,
      useExisting: LibvirtMachineSnapshotsService,
    },
    {
      provide: LIBVIRT_MACHINE_INSIGHTS,
      useExisting: LibvirtMachineInsightsService,
    },
    LibvirtMachineProvisioningService,
    {
      provide: LIBVIRT_MACHINE_PROVISIONING,
      useExisting: LibvirtMachineProvisioningService,
    },
    LibvirtStoragePoolLifecycleService,
    {
      provide: LIBVIRT_STORAGE_POOL_LIFECYCLE,
      useExisting: LibvirtStoragePoolLifecycleService,
    },
    LibvirtNetworkLifecycleService,
    {
      provide: LIBVIRT_NETWORK_LIFECYCLE,
      useExisting: LibvirtNetworkLifecycleService,
    },
    LibvirtNetworkConfigService,
    {
      provide: LIBVIRT_NETWORK_CONFIG,
      useExisting: LibvirtNetworkConfigService,
    },
    LibvirtNetworkConfigXmlService,
    {
      provide: LIBVIRT_NETWORK_CONFIG_XML,
      useExisting: LibvirtNetworkConfigXmlService,
    },
    LibvirtMachineTuningService,
    {
      provide: LIBVIRT_MACHINE_TUNING,
      useExisting: LibvirtMachineTuningService,
    },
    LibvirtMachineStorageService,
    {
      provide: LIBVIRT_MACHINE_STORAGE,
      useExisting: LibvirtMachineStorageService,
    },
    {
      provide: LIBVIRT_HOST_TRANSPORTS,
      inject: [
        ConfigService,
        HostPrivateKeys,
        HostKeyPins,
        LibvirtHostsRepository,
      ],
      useFactory: (
        config: ConfigService,
        keys: HostPrivateKeys,
        pins: HostKeyPins,
        hosts: LibvirtHostsRepository,
      ) =>
        defaultHostTransports(
          config.getOrThrow<string>('app.libvirt.socketDir'),
          {
            pins,
            storedKeys: async (hostId) => {
              const host = await hosts.findById(hostId);
              return {
                current: host?.sealedPrivateKey ?? null,
                pending: host?.pendingSealedPrivateKey ?? null,
              };
            },
            openKey: (hostId, sealed) => keys.open(hostId, sealed),
            promote: (hostId, sealedPending) =>
              hosts.promotePendingKey(hostId, sealedPending),
          },
        ),
    },
  ],
  exports: [
    LIBVIRT_CONSOLE,
    LIBVIRT_HOSTS,
    LIBVIRT_INVENTORY,
    LIBVIRT_INVENTORY_EVENTS,
    LIBVIRT_MACHINE_DEFINITION,
    LIBVIRT_MACHINE_INSIGHTS,
    LIBVIRT_MACHINE_SNAPSHOTS,
    LIBVIRT_MACHINE_LIFECYCLE,
    LIBVIRT_STORAGE_POOL_LIFECYCLE,
    LIBVIRT_MACHINE_PROVISIONING,
    LIBVIRT_NETWORK_LIFECYCLE,
    LIBVIRT_NETWORK_CONFIG,
    LIBVIRT_NETWORK_CONFIG_XML,
    LIBVIRT_MACHINE_TUNING,
    LIBVIRT_MACHINE_STORAGE,
  ],
})
export class LibvirtModule {}
