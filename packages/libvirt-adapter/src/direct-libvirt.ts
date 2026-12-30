import { HostConnectionHooks } from './connection/host-connection-hooks';
import { LibvirtHostConnection } from './connection/host-connection';
import type { HostMetricsSink } from './connection/host-metrics';
import type { HostTransport } from './connection/host-transport';
import type { ConsoleSockets } from './console/console-sockets';
import { LibvirtConsoleService } from './console/libvirt-console.service';
import type { ScreenEncoder } from './console/screen-encoder';
import type { SoundEncoder } from './console/sound-encoder';
import type { ShrinkPng } from './console/screen-picture';
import type { HostId } from './contracts/libvirt-host';
import { LibvirtMachineDefinitionService } from './definition/libvirt-machine-definition.service';
import { LibvirtInventoryEvents } from './events/libvirt-inventory-events.service';
import type { GuestSockets } from './guest/guest-sockets';
import { LibvirtMachineInsightsService } from './insights/libvirt-machine-insights.service';
import { LibvirtInventoryService } from './inventory/libvirt-inventory.service';
import type { LibvirtHost } from './libvirt-host';
import { LibvirtMachineLifecycleService } from './lifecycle/libvirt-machine-lifecycle.service';
import { LibvirtNetworkLifecycleService } from './lifecycle/libvirt-network-lifecycle.service';
import { LibvirtStoragePoolLifecycleService } from './lifecycle/libvirt-storage-pool-lifecycle.service';
import { LibvirtNetworkConfigService } from './networks/libvirt-network-config.service';
import { LibvirtMachineProvisioningService } from './provisioning/libvirt-machine-provisioning.service';
import { LibvirtMachineSnapshotsService } from './snapshots/libvirt-machine-snapshots.service';
import { LibvirtMachineStorageService } from './storage/libvirt-machine-storage.service';
import { LibvirtMachineTuningService } from './tuning/libvirt-machine-tuning.service';

/** What a libvirt daemon is reached through. */
export interface DirectLibvirtOptions {
  hostId: HostId;
  transport: HostTransport;
  consoleSockets: ConsoleSockets;
  /** Without it, RDP is unsupported. */
  guestSockets?: GuestSockets;
  /** Without it, the pictures of screens are made small on this thread. */
  shrinkPng?: ShrinkPng;
  /** Without it, consoles have no video. It needs the VNC sockets on this machine. */
  screenEncoder?: ScreenEncoder;
  /** Without it, consoles have no sound. It needs the VNC sockets on this machine, too. */
  soundEncoder?: SoundEncoder;
  metrics: HostMetricsSink;
}

/** The adapter over a libvirt daemon this process calls itself. */
export const createDirectLibvirt = ({
  hostId,
  transport,
  consoleSockets,
  guestSockets,
  shrinkPng,
  screenEncoder,
  soundEncoder,
  metrics,
}: DirectLibvirtOptions): {
  host: LibvirtHost;
  connection: LibvirtHostConnection;
} => {
  const hooks = new HostConnectionHooks();
  const events = new LibvirtInventoryEvents(hooks);
  const connection = new LibvirtHostConnection(hostId, {
    transport,
    hooks,
    metrics,
  });
  const state = () => connection.state;
  const host: LibvirtHost = {
    hostId,
    ports: {
      inventory: new LibvirtInventoryService(connection),
      console: new LibvirtConsoleService(
        connection,
        state,
        consoleSockets,
        guestSockets,
        shrinkPng,
        screenEncoder,
        soundEncoder,
      ),
      machineLifecycle: new LibvirtMachineLifecycleService(connection),
      machineDefinition: new LibvirtMachineDefinitionService(connection),
      machineInsights: new LibvirtMachineInsightsService(connection),
      machineProvisioning: new LibvirtMachineProvisioningService(
        connection,
        state,
      ),
      machineSnapshots: new LibvirtMachineSnapshotsService(connection),
      machineStorage: new LibvirtMachineStorageService(connection),
      machineTuning: new LibvirtMachineTuningService(connection),
      networkConfig: new LibvirtNetworkConfigService(connection),
      networkLifecycle: new LibvirtNetworkLifecycleService(connection),
      storagePools: new LibvirtStoragePoolLifecycleService(connection),
    },
    state,
    subscribe(listener) {
      const stops = [
        connection.subscribe((next) =>
          listener({ type: 'state', state: next }),
        ),
        events.subscribe((change) => listener({ type: 'change', change })),
      ];
      return () => stops.forEach((stop) => stop());
    },
    start: () => connection.start(),
    stop: () => connection.stop(),
  };
  return { host, connection };
};
