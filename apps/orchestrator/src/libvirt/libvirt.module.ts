import { Logger, Module, type FactoryProvider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AgentLog } from '@rebroid/agent-protocol';
import {
  createLocalLibvirt,
  createRemoteLibvirt,
  NetworkConfigXmlCodec,
  routedLibvirtPorts,
  useAdapterLog,
  type LibvirtPorts,
} from '@rebroid/libvirt-adapter';
import {
  LIBVIRT_CONSOLE,
  LIBVIRT_INVENTORY,
  LIBVIRT_INVENTORY_EVENTS,
  LIBVIRT_MACHINE_DEFINITION,
  LIBVIRT_MACHINE_INSIGHTS,
  LIBVIRT_MACHINE_LIFECYCLE,
  LIBVIRT_MACHINE_PROVISIONING,
  LIBVIRT_MACHINE_SNAPSHOTS,
  LIBVIRT_MACHINE_STORAGE,
  LIBVIRT_MACHINE_TUNING,
  LIBVIRT_NETWORK_CONFIG,
  LIBVIRT_NETWORK_CONFIG_XML,
  LIBVIRT_NETWORK_LIFECYCLE,
  LIBVIRT_STORAGE_POOL_LIFECYCLE,
} from '@rebroid/libvirt-adapter/contracts';
import { createSshLibvirt } from '@rebroid/libvirt-adapter/ssh';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import {
  HOST_AGENTS,
  type HostAgentsPort,
} from '../host-agents/contracts/host-agents.port';
import { HostAgentsModule } from '../host-agents/host-agents.module';
import { MetricsModule } from '../metrics/metrics.module';
import {
  STREAM_RELAY,
  type StreamRelayPort,
} from '../stream-relay/contracts/stream-relay.port';
import { StreamRelayModule } from '../stream-relay/stream-relay.module';
import { LIBVIRT_HOSTS } from './contracts/libvirt-hosts.port';
import { AgentsFeatureShutdownService } from './hosts/agents-feature-shutdown.service';
import { HostKeyPins } from './hosts/host-key-pins';
import { HostPrivateKeys } from './hosts/host-private-keys';
import { sshAddressOf, sshHostKeys } from './hosts/ssh-host-keys';
import {
  LIBVIRT_HOST_FACTORY,
  LibvirtHostsService,
  type LibvirtHostFactory,
} from './hosts/libvirt-hosts.service';
import { LibvirtMetrics } from './metrics/libvirt-metrics';
import { LibvirtHostsRepository } from './persistence/libvirt-hosts.repository';
import { LibvirtPersistenceModule } from './persistence/libvirt-persistence.module';
import { RelayGuestSockets } from './relay-guest-sockets';
import { shrinkPng } from './shrink-png';

const LIBVIRT_PORTS = Symbol('LIBVIRT_PORTS');

const portTokens = {
  inventory: LIBVIRT_INVENTORY,
  console: LIBVIRT_CONSOLE,
  machineLifecycle: LIBVIRT_MACHINE_LIFECYCLE,
  machineDefinition: LIBVIRT_MACHINE_DEFINITION,
  machineInsights: LIBVIRT_MACHINE_INSIGHTS,
  machineProvisioning: LIBVIRT_MACHINE_PROVISIONING,
  machineSnapshots: LIBVIRT_MACHINE_SNAPSHOTS,
  machineStorage: LIBVIRT_MACHINE_STORAGE,
  machineTuning: LIBVIRT_MACHINE_TUNING,
  networkConfig: LIBVIRT_NETWORK_CONFIG,
  networkLifecycle: LIBVIRT_NETWORK_LIFECYCLE,
  storagePools: LIBVIRT_STORAGE_POOL_LIFECYCLE,
} satisfies Record<keyof LibvirtPorts, symbol>;

const portProviders = Object.entries(portTokens).map(
  ([port, provide]): FactoryProvider => ({
    provide,
    inject: [LIBVIRT_PORTS],
    useFactory: (ports: LibvirtPorts) => ports[port as keyof LibvirtPorts],
  }),
);

const adapterLog: AgentLog = {
  debug: (message, fields) => Logger.debug(message, fields?.context),
  info: (message, fields) => Logger.log(message, fields?.context),
  warn: (message, fields) => Logger.warn(message, fields?.context),
  error: (message, fields) => Logger.error(message, undefined, fields?.context),
};

/**
 * The hosts Rebroid manages, and the ports of `@rebroid/libvirt-adapter`
 * routed to them. Other modules use `LIBVIRT_HOSTS` and the tokens of the
 * adapter's contracts; everything else here is internal.
 */
@Module({
  imports: [
    FeatureFlagsModule,
    HostAgentsModule,
    MetricsModule,
    LibvirtPersistenceModule,
    StreamRelayModule,
  ],
  providers: [
    LibvirtMetrics,
    HostKeyPins,
    HostPrivateKeys,
    LibvirtHostsService,
    AgentsFeatureShutdownService,
    { provide: LIBVIRT_HOSTS, useExisting: LibvirtHostsService },
    {
      provide: LIBVIRT_INVENTORY_EVENTS,
      inject: [LibvirtHostsService],
      useFactory: (hosts: LibvirtHostsService) => hosts.inventoryEvents,
    },
    {
      provide: LIBVIRT_PORTS,
      inject: [LibvirtHostsService],
      useFactory: (hosts: LibvirtHostsService) =>
        routedLibvirtPorts((hostId) => hosts.portsOf(hostId)),
    },
    ...portProviders,
    {
      provide: LIBVIRT_NETWORK_CONFIG_XML,
      useValue: new NetworkConfigXmlCodec(),
    },
    {
      provide: LIBVIRT_HOST_FACTORY,
      inject: [
        ConfigService,
        LibvirtMetrics,
        HOST_AGENTS,
        LibvirtHostsRepository,
        HostKeyPins,
        HostPrivateKeys,
        STREAM_RELAY,
      ],
      useFactory:
        (
          config: ConfigService,
          metrics: LibvirtMetrics,
          agents: HostAgentsPort,
          repository: LibvirtHostsRepository,
          pins: HostKeyPins,
          privateKeys: HostPrivateKeys,
          relay: StreamRelayPort,
        ): LibvirtHostFactory =>
        (record) => {
          const hostId = record.id;
          switch (record.kind) {
            case 'local':
              return createLocalLibvirt({
                hostId,
                socketDir: config.getOrThrow('app.libvirt.socketDir'),
                consoleSocketDirs: config.getOrThrow(
                  'app.libvirt.consoleSocketDirs',
                ),
                guestSockets: relay.installed
                  ? new RelayGuestSockets(relay)
                  : undefined,
                shrinkPng,
                consoleVideo: config.getOrThrow('app.libvirt.consoleVideo'),
                metrics,
              });
            case 'agent':
              return createRemoteLibvirt({ hostId, agents });
            case 'ssh':
              return createSshLibvirt({
                hostId,
                address: sshAddressOf(record),
                keys: sshHostKeys(record, { repository, pins, privateKeys }),
                shrinkPng,
                metrics,
              });
          }
        },
    },
  ],
  exports: [
    LIBVIRT_HOSTS,
    LIBVIRT_INVENTORY_EVENTS,
    LIBVIRT_NETWORK_CONFIG_XML,
    ...Object.values(portTokens),
  ],
})
export class LibvirtModule {
  constructor() {
    useAdapterLog(adapterLog);
  }
}
