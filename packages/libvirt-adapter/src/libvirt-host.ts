import type { LibvirtConsolePort } from './contracts/libvirt-console.port';
import type { InventoryChange } from './contracts/libvirt-inventory-events.port';
import type { LibvirtInventoryPort } from './contracts/libvirt-inventory.port';
import type { LibvirtMachineDefinitionPort } from './contracts/libvirt-machine-definition';
import type { LibvirtMachineInsightsPort } from './contracts/libvirt-machine-insights';
import type { LibvirtMachineLifecyclePort } from './contracts/libvirt-machine-lifecycle.port';
import type { LibvirtMachineProvisioningPort } from './contracts/libvirt-machine-provisioning';
import type { LibvirtMachineSnapshotsPort } from './contracts/libvirt-machine-snapshots';
import type { LibvirtMachineStoragePort } from './contracts/libvirt-machine-storage';
import type { LibvirtMachineTuningPort } from './contracts/libvirt-machine-tuning';
import type { LibvirtNetworkConfigPort } from './contracts/libvirt-network-config';
import type { LibvirtNetworkLifecyclePort } from './contracts/libvirt-network-lifecycle.port';
import type { LibvirtStoragePoolLifecyclePort } from './contracts/libvirt-storage-pool-lifecycle.port';
import type { HostId, HostState } from './contracts/libvirt-host';

/** Everything the adapter does on hosts. */
export interface LibvirtPorts {
  inventory: LibvirtInventoryPort;
  console: LibvirtConsolePort;
  machineLifecycle: LibvirtMachineLifecyclePort;
  machineDefinition: LibvirtMachineDefinitionPort;
  machineInsights: LibvirtMachineInsightsPort;
  machineProvisioning: LibvirtMachineProvisioningPort;
  machineSnapshots: LibvirtMachineSnapshotsPort;
  machineStorage: LibvirtMachineStoragePort;
  machineTuning: LibvirtMachineTuningPort;
  networkConfig: LibvirtNetworkConfigPort;
  networkLifecycle: LibvirtNetworkLifecyclePort;
  storagePools: LibvirtStoragePoolLifecyclePort;
}

/**
 * What happens on one host, in order. On connect: `state: connected`, then
 * `resynced`. On loss: `disconnected`, then the new state. On stop:
 * `disconnected`, then `state: disabled`.
 * @public
 */
export type LibvirtHostEvent =
  | { type: 'state'; state: HostState }
  | { type: 'change'; change: InventoryChange };

/** One libvirt host, on this machine or behind an agent. */
export interface LibvirtHost {
  readonly hostId: HostId;
  readonly ports: LibvirtPorts;
  state(): HostState;
  /** Returns a function that stops the events. */
  subscribe(listener: (event: LibvirtHostEvent) => void): () => void;
  /** May be called again after `stop`. Port calls while stopped reject with `HostUnavailable`. */
  start(): void;
  stop(): Promise<void>;
}
