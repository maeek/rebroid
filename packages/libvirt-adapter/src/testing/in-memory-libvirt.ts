import { restoreDomainSecrets } from '../xml/full-domain-xml';
import { randomUUID } from 'node:crypto';
import type { Duplex, Readable } from 'node:stream';
import { encodePng } from '@rebroid/rfb';
import { authenticateVnc } from '../console/vnc-security';
import { deriveConsoleInfo, vdagentSupported } from '../console/console-info';
import { isUnderDirs } from '../console/console-sockets';
import {
  type ConsoleSetupResult,
  type HostConsoleStatus,
  type LibvirtConsolePort,
  type MachineConsoleInfo,
  type MachineRun,
  type MachineScreenshot,
  type OpenedGuest,
  type OpenedVnc,
  RDP_PORT,
} from '../contracts/libvirt-console.port';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import {
  type HostId,
  type HostKind,
  type HostState,
  type HostSummary,
  isMachineUuid,
  type MachineRef,
} from '../contracts/libvirt-host';
import type { LibvirtHost } from '../libvirt-host';
import { routedLibvirtPorts } from '../operations/routed-libvirt-ports';
import type {
  InventoryChange,
  LibvirtInventoryEventsPort,
} from '../contracts/libvirt-inventory-events.port';
import {
  definitionRevision,
  editDefinitionXml,
  readDefinitionXml,
} from '../xml/machine-definition-xml';
import { readMachineXml } from '../inventory/machine-xml';
import { fakeDefinitionXml } from './fake-definition-xml';
import { fakeDomainCapabilities } from './fake-domain-capabilities';
import type {
  GuestAddressReport,
  LibvirtMachineInsightsPort,
} from '../contracts/libvirt-machine-insights';
import { isGuestAddressFor, rdpAddressesOf } from '../guest/guest-address';
import { rdpFailureOf } from '../guest/guest-sockets';
import { compatibilityOf } from '../insights/compatibility';
import { runningDifferences } from '../definition/definition-differences';
import { pendingChangesOf } from '../insights/definition-drift';
import type { HostResources } from '../contracts/libvirt-host-resources';
import type {
  MachineStats,
  MachineStatsOfHost,
} from '../contracts/libvirt-machine-stats';
import type { LibvirtInventoryPort } from '../contracts/libvirt-inventory.port';
import type {
  LibvirtMachineDefinitionPort,
  MachineDefinition,
} from '../contracts/libvirt-machine-definition';
import type { LibvirtMachineLifecyclePort } from '../contracts/libvirt-machine-lifecycle.port';
import {
  type LibvirtStoragePoolLifecyclePort,
  type StoragePoolRef,
  type VolumeUploadSpec,
  volumeUploadFormat,
} from '../contracts/libvirt-storage-pool-lifecycle.port';
import type {
  MachineDetail,
  MachineState,
  MachineStateReason,
} from '../contracts/libvirt-machine';
import type {
  NetworkDefinition,
  NetworkRef,
  NetworkSummary,
} from '../contracts/libvirt-network';
import type { LibvirtNetworkLifecyclePort } from '../contracts/libvirt-network-lifecycle.port';
import type {
  StoragePoolSummary,
  VolumeSummary,
} from '../contracts/libvirt-storage';
import {
  defaultFakeConsole,
  factsOfFakeConsole,
  setUpFakeConsole,
  takeFakeClipboard,
  fakeRfbEndpoints,
  type FakeConsoleConfig,
  type FakeVncPeer,
  type VncEndpointFactory,
} from './fake-console';
import { echoEndpoint, type GuestEndpointFactory } from './fake-guest';
import type {
  SeedHost,
  SeedMachine,
  SeedNetwork,
  SeedPool,
} from './inventory-seed';

const MIB = 1024 * 1024;

/** The ports of the libvirt adapter, the way a test can name a call to fail or hold. */
export type InMemoryLibvirtCall =
  | 'readHostResources'
  | 'readHostSnapshot'
  | 'getMachine'
  | 'getMachineXml'
  | 'getMachineStats'
  | 'listMachineStats'
  | 'getConsoleInfo'
  | 'getRun'
  | 'screenshot'
  | 'setUpConsole'
  | 'takeClipboard'
  | 'getDefinition'
  | 'getInsights'
  | 'applyDefinition'
  | 'openVnc'
  | 'openRdp'
  | 'openGuest'
  | 'listNetworks'
  | 'getNetworkXml'
  | 'startNetwork'
  | 'stopNetwork'
  | 'setNetworkAutostart'
  | 'defineNetwork'
  | 'removeNetwork'
  | 'listStoragePools'
  | 'getStoragePoolXml'
  | 'listVolumes'
  | 'start'
  | 'shutdown'
  | 'forceOff'
  | 'reboot'
  | 'reset'
  | 'pause'
  | 'resume'
  | 'setAutostart'
  | 'createPool'
  | 'activatePool'
  | 'deactivatePool'
  | 'setPoolAutostart'
  | 'removePool'
  | 'deleteVolume'
  | 'uploadVolume'
  | 'createVolume';

/** A machine's console: what the running machine has and what its next start will have. */
interface StoredConsole {
  live: FakeConsoleConfig;
  inactive: FakeConsoleConfig;
}

interface StoredMachine {
  detail: MachineDetail;
  /** libvirt's id of the current run; null while shut off. */
  runId: number | null;
  console: StoredConsole;
  /** The leases of its guest; until a test sets them, its agent reports an address of each interface. */
  leases?: readonly string[];
  title: string;
  /** The stored definition once it was edited; until then it is derived from `detail`. */
  definitionXml?: string;
  /** The definition the current run started with, once a run started here; until then the seeded one. */
  runningXml?: string;
  /** A guest that never acts on a shutdown request: the call is accepted and nothing happens. */
  ignoresShutdown: boolean;
}

interface StoredPool {
  summary: StoragePoolSummary;
  volumes: VolumeSummary[];
}

interface StoredHost {
  id: HostId;
  name: string;
  kind: HostKind;
  enabled: boolean;
  state: HostState;
  machines: Map<string, StoredMachine>;
  networks: Map<string, NetworkSummary>;
  pools: Map<string, StoredPool>;
  /** How many times the host's resources were read, which drives the counters. */
  resourceReads: number;
}

interface InjectedFailure {
  call: InMemoryLibvirtCall | '*';
  hostId: HostId | undefined;
  error: LibvirtAdapterError;
  remaining: number;
}

interface Hold {
  call: InMemoryLibvirtCall;
  hostId: HostId | undefined;
  gate: Promise<void>;
}

export interface InMemoryHostOptions {
  id: HostId;
  name?: string;
  kind?: HostKind;
  /** Defaults to true: the host starts connected. False starts it `connecting`. */
  connected?: boolean;
  /** What the host holds. Defaults to nothing. */
  seed?: SeedHost;
}

/** One recorded read, for tests that count calls (debounce, caching). */
export interface InMemoryLibvirtCallRecord {
  call: InMemoryLibvirtCall;
  hostId: HostId;
  uuid?: string;
}

const info = (id: HostId) => ({
  hostname: `${id}.test`,
  libvirtVersion: '12.10.0',
  qemuVersion: '9.2.0',
  kvm: true,
});

const stateReasonOf = (state: MachineState): MachineStateReason => {
  if (state === 'running') return 'booted';
  if (state === 'paused') return 'user';
  return 'unknown';
};

const consoleOf = (seed: SeedMachine): FakeConsoleConfig => ({
  ...defaultFakeConsole(),
  // A seeded VNC graphics listens on an address, as the seed says.
  vnc: seed.graphics.some(({ type }) => type === 'vnc') ? 'tcp' : 'none',
  password: seed.graphicsPassword ?? null,
});

const machineOf = (
  hostId: HostId,
  seed: SeedMachine,
  runId: number | null,
): StoredMachine => ({
  title: '',
  ignoresShutdown: false,
  runId,
  console: { live: consoleOf(seed), inactive: consoleOf(seed) },
  detail: {
    hostId,
    uuid: seed.uuid,
    name: seed.name,
    state: seed.state,
    stateReason: stateReasonOf(seed.state),
    vcpus: seed.vcpus,
    memoryBytes: seed.memoryMiB * MIB,
    firmware: { type: 'bios', secureBoot: false },
    osId: null,
    autostart: seed.autostart,
    persistent: seed.persistent,
    disks: seed.disks.map((disk) => ({
      target: disk.target,
      bus: disk.bus,
      device: disk.device,
      source: { kind: 'file', path: disk.file },
    })),
    interfaces: seed.interfaces.map((nic) => ({
      mac: nic.mac,
      model: nic.model,
      attachment: { kind: 'network', network: nic.network },
    })),
    graphics: seed.graphics.map((graphics) => ({
      type: graphics.type,
      listen: { kind: 'address', address: graphics.address, port: 5900 },
    })),
  },
});

const networkOf = (hostId: HostId, seed: SeedNetwork): NetworkSummary => ({
  hostId,
  uuid: seed.uuid,
  name: seed.name,
  state: seed.active ? 'active' : 'inactive',
  autostart: seed.autostart,
  forward: seed.forward,
  bridge: seed.bridge,
  ipRanges: seed.ip
    ? [
        {
          family: 'ipv4',
          address: seed.ip.address,
          prefix: seed.ip.prefix,
          dhcpRanges: seed.ip.dhcp ? [seed.ip.dhcp] : [],
        },
      ]
    : [],
});

const poolOf = (hostId: HostId, seed: SeedPool): StoredPool => {
  const volumes: VolumeSummary[] = seed.volumes.map((volume) => ({
    hostId,
    poolUuid: seed.uuid,
    name: volume.name,
    format: volume.format,
    capacityBytes: volume.capacityBytes,
    allocationBytes: Math.floor(volume.capacityBytes / 4),
  }));
  const allocationBytes = volumes.reduce(
    (sum, volume) => sum + (volume.allocationBytes ?? 0),
    0,
  );
  const capacityBytes = 100 * MIB;
  return {
    volumes,
    summary: {
      hostId,
      uuid: seed.uuid,
      name: seed.name,
      state: seed.active ? 'running' : 'inactive',
      autostart: seed.autostart,
      capacityBytes,
      allocationBytes,
      availableBytes: capacityBytes - allocationBytes,
      type: seed.type,
      path: seed.path,
    },
  };
};

/**
 * The state of a fresh libvirt `test:///default`: one running machine, one
 * active network and one active storage pool. The event contract's actions
 * address these.
 */
export const freshHostSeed = (id: HostId): SeedHost => ({
  id,
  machines: [
    {
      name: 'test',
      uuid: '6695eb01-f6a4-8304-79aa-97f2502e193f',
      vcpus: 2,
      memoryMiB: 8,
      state: 'running',
      autostart: false,
      persistent: true,
      disks: [],
      interfaces: [],
      graphics: [],
    },
  ],
  networks: [
    {
      name: 'default',
      uuid: 'dd8fe884-6c02-601e-7551-cca97df1c5df',
      forward: 'nat',
      bridge: 'virbr0',
      ip: {
        address: '192.168.122.1',
        prefix: 24,
        dhcp: { start: '192.168.122.2', end: '192.168.122.254' },
      },
      active: true,
      autostart: false,
    },
  ],
  pools: [
    {
      name: 'default-pool',
      uuid: 'dfe224cb-28fb-8dd0-a4cd-b4f1f1ba5f3b',
      type: 'dir',
      path: '/default-pool',
      active: true,
      autostart: false,
      volumes: [],
    },
  ],
});

/** What each pair of configurations came to: comparing them is most of the work of a test that lists machines. */
const knownRestarts = new Map<string, boolean>();

const needsRestart = (xml: { running: string; next: string }) => {
  if (xml.running === xml.next) return false;
  const key = `${xml.running}\0${xml.next}`;
  const known =
    knownRestarts.get(key) ??
    pendingChangesOf(xml.running, xml.next).length > 0;
  knownRestarts.set(key, known);
  return known;
};

/**
 * An in-memory libvirt for domain tests: a view for each libvirt contract
 * (`LIBVIRT_INVENTORY` as `inventoryPort`, `LIBVIRT_INVENTORY_EVENTS` as
 * `eventsPort`) over several hosts, and one host as `hostView`. A test scripts it: change objects the way virt-manager
 * or virsh would (each change sends its event), drop and restore a host, fail
 * a call, or hold one until the test lets it go. The same contract suites that
 * run against real daemons run against it, so it cannot drift from the adapter.
 *
 * Reads are not delayed and events are delivered before the scripting call
 * returns. Not shipped (the build excludes `testing/`).
 */
export class InMemoryLibvirt implements LibvirtInventoryPort {
  /** Every read that reached a connected host, oldest first. */
  readonly calls: InMemoryLibvirtCallRecord[] = [];
  readonly #hosts = new Map<HostId, StoredHost>();
  readonly #stateListeners = new Set<
    (hostId: HostId, state: HostState) => void
  >();
  readonly #changeListeners = new Set<(change: InventoryChange) => void>();
  readonly #failures: InjectedFailure[] = [];
  readonly #holds = new Set<Hold>();
  /** The fake RFB servers `openVnc` opened, while the default factory is in use. */
  readonly vncPeers: FakeVncPeer[] = [];
  #vncEndpoints: VncEndpointFactory = fakeRfbEndpoints(this.vncPeers);
  #rdpEndpoint: GuestEndpointFactory = echoEndpoint;
  #guestEndpoint: GuestEndpointFactory = echoEndpoint;
  #consoleSocketDirs: readonly string[] = ['/var/lib/libvirt/qemu'];
  /** SSH hosts whose sshd refuses console channels, and the last refusal of each. */
  readonly #refusingForwarding = new Set<HostId>();
  readonly #consoleFailures = new Map<
    HostId,
    NonNullable<HostConsoleStatus['lastFailure']>
  >();
  readonly #sshChannels = new Map<HostId, number>();
  #lastDomainId = 0;

  constructor(hosts: readonly InMemoryHostOptions[] = []) {
    for (const host of hosts) this.addHost(host);
  }

  // ---- scripting: hosts ----

  addHost(options: InMemoryHostOptions): void {
    const connected = options.connected ?? true;
    const host: StoredHost = {
      id: options.id,
      name: options.name ?? options.id,
      kind: options.kind ?? 'agent',
      enabled: true,
      state: connected
        ? { state: 'connected', since: new Date(), info: info(options.id) }
        : { state: 'connecting', since: new Date() },
      machines: new Map(),
      networks: new Map(),
      pools: new Map(),
      resourceReads: 0,
    };
    this.#hosts.set(host.id, host);
    if (options.seed) this.loadSeed(options.seed);
  }

  /** Replaces what a host holds with the seed's objects. The host must exist. */
  loadSeed(seed: SeedHost): void {
    const host = this.#host(seed.id);
    host.machines = new Map(
      seed.machines.map((machine) => [
        machine.uuid,
        machineOf(
          host.id,
          machine,
          machine.state === 'shutoff' ? null : this.#newDomainId(),
        ),
      ]),
    );
    host.networks = new Map(
      seed.networks.map((network) => [
        network.uuid,
        networkOf(host.id, network),
      ]),
    );
    host.pools = new Map(
      seed.pools.map((pool) => [pool.uuid, poolOf(host.id, pool)]),
    );
  }

  /** Sets a host's state and notifies state listeners. No inventory event is sent. */
  setHostState(hostId: HostId, state: HostState): void {
    this.#host(hostId).state = state;
    for (const listener of [...this.#stateListeners]) listener(hostId, state);
  }

  /** The host becomes connected, subscribed again and resynced. */
  connect(hostId: HostId): void {
    this.setHostState(hostId, {
      state: 'connected',
      since: new Date(),
      info: info(hostId),
    });
    this.emit({ hostId, kind: 'resynced' });
  }

  /** The connection to the host is lost: reads fail until `restore`. */
  drop(hostId: HostId): void {
    this.#end(hostId, {
      state: 'unreachable',
      since: new Date(),
      reason: {
        code: 'connection-lost',
        message: 'The connection to the host was lost.',
      },
    });
  }

  /** Ends a connection the way the adapter does: `disconnected`, then the new state. */
  #end(hostId: HostId, state: HostState): void {
    // The port refuses calls from here on, whoever reacts to the event first.
    this.#host(hostId).state = state;
    this.emit({ hostId, kind: 'disconnected' });
    this.setHostState(hostId, state);
  }

  /** The host is reachable again: connected, then `resynced`. */
  restore(hostId: HostId): void {
    this.connect(hostId);
  }

  /** Like restarting libvirtd: the connection drops and the host comes back with a fresh state. */
  restart(hostId: HostId): void {
    this.drop(hostId);
    this.loadSeed(freshHostSeed(hostId));
    this.restore(hostId);
  }

  /** Disables the host the way turning the feature off does. */
  disable(hostId: HostId): void {
    this.#end(hostId, { state: 'disabled' });
  }

  /** Removes the host entirely. */
  deleteHost(hostId: HostId): void {
    this.#host(hostId);
    this.#hosts.delete(hostId);
    this.emit({ hostId, kind: 'disconnected' });
    for (const listener of [...this.#stateListeners]) {
      listener(hostId, { state: 'disabled' });
    }
  }

  /** Changes a host's record. */
  updateHost(
    hostId: HostId,
    change: { name?: string; enabled?: boolean },
  ): HostSummary {
    const host = this.#host(hostId);
    if (change.name !== undefined) host.name = change.name;
    if (change.enabled !== undefined && change.enabled !== host.enabled) {
      host.enabled = change.enabled;
      if (change.enabled) this.connect(hostId);
      else this.disable(hostId);
    }
    return this.#summary(host);
  }

  /** Sends an event as it stands. */
  emit(change: InventoryChange): void {
    for (const listener of [...this.#changeListeners]) {
      try {
        listener(change);
      } catch {
        // The real port logs a throwing listener and carries on.
      }
    }
  }

  // ---- scripting: outside changes (virt-manager, virsh) ----

  startMachine(hostId: HostId, uuid: string): void {
    const machine = this.#machine(hostId, uuid);
    this.#expectState(machine, ['shutoff', 'crashed']);
    this.#setState(machine, 'running');
    this.#emitMachine(hostId, uuid, 'started');
  }

  forceOffMachine(hostId: HostId, uuid: string): void {
    const machine = this.#machine(hostId, uuid);
    this.#expectState(machine, ['running', 'paused', 'blocked']);
    this.#setState(machine, 'shutoff');
    this.#emitMachine(hostId, uuid, 'stopped');
    if (!machine.detail.persistent) {
      this.#host(hostId).machines.delete(uuid);
      this.#emitMachine(hostId, uuid, 'undefined');
    }
  }

  pauseMachine(hostId: HostId, uuid: string): void {
    const machine = this.#machine(hostId, uuid);
    this.#expectState(machine, ['running']);
    this.#setState(machine, 'paused');
    this.#emitMachine(hostId, uuid, 'paused');
  }

  resumeMachine(hostId: HostId, uuid: string): void {
    const machine = this.#machine(hostId, uuid);
    this.#expectState(machine, ['paused']);
    this.#setState(machine, 'running');
    this.#emitMachine(hostId, uuid, 'resumed');
  }

  /** Undefines a running machine; it keeps running as a transient one, like `virsh undefine` on a running domain. */
  undefineRunningMachine(hostId: HostId, uuid: string): void {
    const machine = this.#machine(hostId, uuid);
    this.#expectState(machine, ['running', 'paused', 'blocked']);
    machine.detail.persistent = false;
    this.#emitMachine(hostId, uuid, 'config');
  }

  /** Defines a stopped, persistent machine and returns its UUID. */
  defineMachine(
    hostId: HostId,
    spec: { name: string; uuid?: string; vcpus?: number; memoryMiB?: number },
  ): string {
    const uuid = spec.uuid ?? randomUUID();
    const host = this.#host(hostId);
    host.machines.set(
      uuid,
      machineOf(
        hostId,
        {
          name: spec.name,
          uuid,
          vcpus: spec.vcpus ?? 1,
          memoryMiB: spec.memoryMiB ?? 128,
          state: 'shutoff',
          autostart: false,
          persistent: true,
          disks: [],
          interfaces: [],
          graphics: [],
        },
        null,
      ),
    );
    this.#emitMachine(hostId, uuid, 'defined');
    return uuid;
  }

  undefineMachine(hostId: HostId, uuid: string): void {
    this.#machine(hostId, uuid);
    this.#host(hostId).machines.delete(uuid);
    this.#emitMachine(hostId, uuid, 'undefined');
  }

  /** Renames a machine, a configuration change that keeps its UUID. */
  renameMachine(hostId: HostId, uuid: string, name: string): void {
    this.#machine(hostId, uuid).detail.name = name;
    this.#emitMachine(hostId, uuid, 'config');
  }

  setMachineTitle(hostId: HostId, uuid: string, title: string): void {
    this.#machine(hostId, uuid).title = title;
    this.#emitMachine(hostId, uuid, 'config');
  }

  setMachineAutostart(hostId: HostId, uuid: string, autostart: boolean): void {
    this.#machine(hostId, uuid).detail.autostart = autostart;
    this.#emitMachine(hostId, uuid, 'config');
  }

  /** The guest ignores shutdown requests (ACPI and agent): `shutdown` is accepted and the machine keeps running. */
  ignoreShutdownRequests(hostId: HostId, uuid: string): void {
    this.#machine(hostId, uuid).ignoresShutdown = true;
  }

  /** Changes a machine without sending its event, so a test can see a snapshot patched only by an event it sends itself. */
  changeMachineQuietly(
    hostId: HostId,
    uuid: string,
    change: (detail: MachineDetail) => void,
  ): void {
    change(this.#machine(hostId, uuid).detail);
  }

  /** Removes a machine without sending its event. */
  removeMachineQuietly(hostId: HostId, uuid: string): void {
    this.#machine(hostId, uuid);
    this.#host(hostId).machines.delete(uuid);
  }

  startNetwork(hostId: HostId, uuid: string): void {
    this.#network(hostId, uuid).state = 'active';
    this.#emitObject(hostId, 'network', uuid, 'started');
  }

  stopNetwork(hostId: HostId, uuid: string): void {
    this.#network(hostId, uuid).state = 'inactive';
    this.#emitObject(hostId, 'network', uuid, 'stopped');
  }

  startPool(hostId: HostId, uuid: string): void {
    this.#pool(hostId, uuid).summary.state = 'running';
    this.#emitObject(hostId, 'storage-pool', uuid, 'started');
  }

  stopPool(hostId: HostId, uuid: string): void {
    this.#pool(hostId, uuid).summary.state = 'inactive';
    this.#emitObject(hostId, 'storage-pool', uuid, 'stopped');
  }

  refreshPool(hostId: HostId, uuid: string): void {
    this.#pool(hostId, uuid);
    this.#emitObject(hostId, 'storage-pool', uuid, 'config');
  }

  addVolume(
    hostId: HostId,
    poolUuid: string,
    name: string,
    capacityBytes: number,
  ): void {
    const pool = this.#pool(hostId, poolUuid);
    pool.volumes.push({
      hostId,
      poolUuid,
      name,
      format: 'qcow2',
      capacityBytes,
      allocationBytes: 0,
    });
    this.#emitObject(hostId, 'storage-pool', poolUuid, 'config');
  }

  // ---- scripting: the console ----

  /**
   * Changes a machine's console definition, the next start's XML. A shut off
   * machine takes it at once; a running one keeps its live console until it
   * restarts, so its info reads `restart-required` when the change sets the
   * console up.
   */
  configureConsole(
    hostId: HostId,
    uuid: string,
    patch: Partial<FakeConsoleConfig>,
  ): void {
    const machine = this.#machine(hostId, uuid);
    Object.assign(machine.console.inactive, patch);
    if (machine.runId === null) {
      Object.assign(machine.console.live, patch);
    }
    this.#emitMachine(hostId, machine.detail.uuid, 'config');
  }

  /** Changes only what the running machine has, such as a guest agent that connects. */
  changeLiveConsole(
    hostId: HostId,
    uuid: string,
    patch: Partial<FakeConsoleConfig>,
  ): void {
    Object.assign(this.#machine(hostId, uuid).console.live, patch);
  }

  /** Replaces what streams `openVnc` hands out, for example with a fake RFB server. */
  useVncEndpoints(factory: VncEndpointFactory): void {
    this.#vncEndpoints = factory;
  }

  /** Replaces what streams `openRdp` hands out, for example with a TLS server's. */
  useRdpEndpoints(factory: GuestEndpointFactory): void {
    this.#rdpEndpoint = factory;
  }

  /** Replaces what streams `openGuest` hands out, for example with a fake VNC server's. */
  useGuestEndpoints(factory: GuestEndpointFactory): void {
    this.#guestEndpoint = factory;
  }

  /** Sets the addresses the host leased to a machine's guest; none makes it unknown. */
  setGuestAddresses(
    hostId: HostId,
    uuid: string,
    addresses: readonly string[],
  ): void {
    this.#machine(hostId, uuid).leases = addresses;
  }

  /**
   * Makes an SSH host's sshd refuse (or accept again) console channels. A
   * refused `openVnc` is `Denied` with `console_forwarding_refused` and is
   * recorded with its time for `consoleStatus`; the next open that succeeds
   * clears it. A refused `openRdp` or `openGuest` is not recorded.
   */
  refuseConsoleForwarding(hostId: HostId, refuse = true): void {
    if (refuse) this.#refusingForwarding.add(hostId);
    else this.#refusingForwarding.delete(hostId);
  }

  /** What an SSH host's console transport would report. */
  consoleStatus(hostId: HostId): HostConsoleStatus {
    if (this.#hosts.get(hostId)?.kind !== 'ssh') {
      return { lastFailure: null, sshSession: 'n/a' };
    }
    return {
      lastFailure: this.#consoleFailures.get(hostId) ?? null,
      sshSession: (this.#sshChannels.get(hostId) ?? 0) > 0 ? 'open' : 'idle',
    };
  }

  /** The directories the hosts' sockets can be reached under (default libvirt's state directory). */
  setConsoleSocketDirs(dirs: readonly string[]): void {
    this.#consoleSocketDirs = dirs;
  }

  /** Changes the versions a connected host reports. */
  setHostVersions(
    hostId: HostId,
    versions: { libvirtVersion?: string; qemuVersion?: string },
  ): void {
    const { state } = this.#host(hostId);
    if (state.state !== 'connected') return;
    Object.assign(state.info, versions);
  }

  // ---- scripting: failures and holds ----

  /**
   * Makes the next `times` calls of `call` (any read when `'*'`) fail with
   * `error`, on `hostId` or on any host. Injected failures win over a host
   * being down.
   */
  failNext(
    call: InMemoryLibvirtCall | '*',
    error: LibvirtAdapterError,
    options: { hostId?: HostId; times?: number } = {},
  ): void {
    this.#failures.push({
      call,
      hostId: options.hostId,
      error,
      remaining: options.times ?? 1,
    });
  }

  /** Stops injecting failures. */
  clearFailures(): void {
    this.#failures.length = 0;
  }

  /** Holds every later call of `call` on a connected host until the returned function is called. */
  hold(call: InMemoryLibvirtCall, hostId?: HostId): () => void {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const hold: Hold = { call, hostId, gate };
    this.#holds.add(hold);
    return () => {
      this.#holds.delete(hold);
      release();
    };
  }

  /** How many reads of `call` reached a connected host, optionally for one host. */
  callCount(call: InMemoryLibvirtCall, hostId?: HostId): number {
    return this.calls.filter(
      (record) =>
        record.call === call &&
        (hostId === undefined || record.hostId === hostId),
    ).length;
  }

  // ---- the ports ----

  /** Every host with its current state. */
  list(): HostSummary[] {
    return [...this.#hosts.values()].map((host) => this.#summary(host));
  }

  /** Notifies on every state change of any host. Returns a function that stops it. */
  subscribeStates(
    listener: (hostId: HostId, state: HostState) => void,
  ): () => void {
    this.#stateListeners.add(listener);
    return () => {
      this.#stateListeners.delete(listener);
    };
  }

  /**
   * One host of the fake as the adapter's factories return it. The ports the
   * fake does not have answer `Unsupported`.
   */
  hostView(hostId: HostId): LibvirtHost {
    const missing = routedLibvirtPorts(() => {
      throw new LibvirtAdapterError('Unsupported');
    });
    return {
      hostId,
      ports: {
        ...missing,
        inventory: this,
        console: this.consolePort,
        machineLifecycle: this.lifecyclePort,
        machineDefinition: this.definitionPort,
        machineInsights: this.insightsPort,
        networkLifecycle: this.networkLifecyclePort,
        storagePools: this.storagePoolLifecyclePort,
      },
      state: () => this.#host(hostId).state,
      subscribe: (listener) => {
        const stops = [
          this.subscribeStates((id, state) => {
            if (id === hostId) listener({ type: 'state', state });
          }),
          this.eventsPort.subscribe((change) => {
            if (change.hostId === hostId) listener({ type: 'change', change });
          }),
        ];
        return () => stops.forEach((stop) => stop());
      },
      start: () => this.connect(hostId),
      stop: async () => this.disable(hostId),
    };
  }

  /** The `LIBVIRT_INVENTORY_EVENTS` view of the fake. */
  get eventsPort(): LibvirtInventoryEventsPort {
    return {
      subscribe: (listener) => {
        this.#changeListeners.add(listener);
        return () => {
          this.#changeListeners.delete(listener);
        };
      },
    };
  }

  /** The `LIBVIRT_INVENTORY` view of the fake. */
  get inventoryPort(): LibvirtInventoryPort {
    return this;
  }

  /**
   * The `LIBVIRT_MACHINE_LIFECYCLE` view of the fake. It follows libvirt's test
   * driver: an action that does not fit the state is `InvalidState`, a
   * transient machine disappears when it stops, and a shutdown request is
   * accepted and acted on at once unless the guest ignores it.
   */
  get lifecyclePort(): LibvirtMachineLifecyclePort {
    const act = async (
      call: InMemoryLibvirtCall,
      ref: MachineRef,
      signal: AbortSignal | undefined,
      change: (machine: StoredMachine) => void,
    ) => {
      const host = await this.#read(call, ref.hostId, ref.uuid, signal);
      change(this.#storedMachine(host, ref.uuid));
    };
    return {
      start: (ref, signal) =>
        act('start', ref, signal, (machine) => {
          this.#expectState(machine, ['shutoff']);
          this.#setState(machine, 'running', 'booted');
          this.#emitMachine(ref.hostId, machine.detail.uuid, 'started');
        }),
      shutdown: (ref, signal) =>
        act('shutdown', ref, signal, (machine) => {
          this.#expectNotShutOff(machine);
          if (machine.ignoresShutdown) return;
          this.#stop(ref.hostId, machine, 'shutdown');
        }),
      forceOff: (ref, signal) =>
        act('forceOff', ref, signal, (machine) => {
          this.#expectNotShutOff(machine);
          this.#stop(ref.hostId, machine, 'destroyed');
        }),
      reboot: (ref, signal) =>
        act('reboot', ref, signal, (machine) => {
          this.#expectNotShutOff(machine);
          this.#setState(machine, 'running', 'booted');
        }),
      reset: (ref, signal) =>
        act('reset', ref, signal, (machine) => {
          this.#expectNotShutOff(machine);
        }),
      pause: (ref, signal) =>
        act('pause', ref, signal, (machine) => {
          this.#expectState(machine, ['running', 'blocked']);
          this.#setState(machine, 'paused', 'user');
          this.#emitMachine(ref.hostId, machine.detail.uuid, 'paused');
        }),
      resume: (ref, signal) =>
        act('resume', ref, signal, (machine) => {
          this.#expectState(machine, ['paused']);
          this.#setState(machine, 'running', 'unpaused');
          this.#emitMachine(ref.hostId, machine.detail.uuid, 'resumed');
        }),
      setAutostart: (ref, enabled, signal) =>
        // libvirt sends no event for this.
        act('setAutostart', ref, signal, (machine) => {
          machine.detail.autostart = enabled;
        }),
    };
  }

  /**
   * The `LIBVIRT_STORAGE_POOL_LIFECYCLE` view of the fake. An action that does
   * not fit the pool's state is `InvalidState`, as libvirt's drivers refuse it.
   */
  get storagePoolLifecyclePort(): LibvirtStoragePoolLifecyclePort {
    const act = async (
      call: InMemoryLibvirtCall,
      ref: StoragePoolRef,
      signal: AbortSignal | undefined,
      change: (host: StoredHost, pool: StoredPool) => void,
    ) => {
      const host = await this.#read(call, ref.hostId, ref.uuid, signal);
      const pool = host.pools.get(ref.uuid);
      if (!pool) throw new LibvirtAdapterError('NotFound');
      change(host, pool);
    };
    const createOrUpload = async (
      ref: StoragePoolRef,
      spec: VolumeUploadSpec,
      body: Readable | undefined,
      signal?: AbortSignal,
    ) => {
      const format = volumeUploadFormat(spec.name);
      if (!format) throw new LibvirtAdapterError('Unsupported');
      const host = await this.#read(
        body ? 'uploadVolume' : 'createVolume',
        ref.hostId,
        ref.uuid,
        signal,
      );
      const pool = host.pools.get(ref.uuid);
      if (!pool) throw new LibvirtAdapterError('NotFound');
      if (pool.summary.state === 'inactive') {
        throw new LibvirtAdapterError('InvalidState');
      }
      if (pool.volumes.some((volume) => volume.name === spec.name)) {
        throw new LibvirtAdapterError(
          'InvalidState',
          undefined,
          'volume_exists',
        );
      }
      const volume: VolumeSummary = {
        hostId: ref.hostId,
        poolUuid: ref.uuid,
        name: spec.name,
        format,
        capacityBytes: spec.sizeBytes,
        allocationBytes: 0,
      };
      pool.volumes.push(volume);
      if (!body) {
        this.#emitObject(ref.hostId, 'storage-pool', ref.uuid, 'config');
        return;
      }
      try {
        let received = 0;
        for await (const chunk of body as Readable) {
          signal?.throwIfAborted();
          received += (chunk as Buffer).length;
          if (received > spec.sizeBytes) {
            throw new LibvirtAdapterError('Failed');
          }
        }
        signal?.throwIfAborted();
        if (received !== spec.sizeBytes) {
          throw new LibvirtAdapterError('Failed');
        }
      } catch (error) {
        const index = pool.volumes.indexOf(volume);
        if (index >= 0) pool.volumes.splice(index, 1);
        throw signal?.aborted ? signal.reason : error;
      }
      volume.allocationBytes = spec.sizeBytes;
      pool.summary.allocationBytes += spec.sizeBytes;
      pool.summary.availableBytes = Math.max(
        0,
        pool.summary.availableBytes - spec.sizeBytes,
      );
      this.#emitObject(ref.hostId, 'storage-pool', ref.uuid, 'config');
    };
    return {
      create: async (hostId, spec, signal) => {
        const host = await this.#read('createPool', hostId, undefined, signal);
        const taken = [...host.pools.values()].some(
          ({ summary }) => summary.name === spec.name,
        );
        if (taken) throw new LibvirtAdapterError('InvalidState');
        const uuid = randomUUID();
        const pool = poolOf(hostId, {
          uuid,
          name: spec.name,
          type: 'dir',
          path: spec.path,
          active: false,
          autostart: spec.autostart,
          volumes: [],
        });
        host.pools.set(uuid, pool);
        this.#emitObject(hostId, 'storage-pool', uuid, 'defined');
        if (spec.start) {
          pool.summary.state = 'running';
          this.#emitObject(hostId, 'storage-pool', uuid, 'started');
        }
        return { uuid };
      },
      activate: (ref, signal) =>
        act('activatePool', ref, signal, (_host, pool) => {
          if (pool.summary.state !== 'inactive') {
            throw new LibvirtAdapterError('InvalidState');
          }
          pool.summary.state = 'running';
          this.#emitObject(ref.hostId, 'storage-pool', ref.uuid, 'started');
        }),
      deactivate: (ref, signal) =>
        act('deactivatePool', ref, signal, (_host, pool) => {
          if (pool.summary.state === 'inactive') {
            throw new LibvirtAdapterError('InvalidState');
          }
          pool.summary.state = 'inactive';
          this.#emitObject(ref.hostId, 'storage-pool', ref.uuid, 'stopped');
        }),
      setAutostart: (ref, enabled, signal) =>
        // libvirt sends no event for this.
        act('setPoolAutostart', ref, signal, (_host, pool) => {
          pool.summary.autostart = enabled;
        }),
      remove: (ref, signal) =>
        act('removePool', ref, signal, (host, pool) => {
          if (pool.summary.state !== 'inactive') {
            throw new LibvirtAdapterError('InvalidState');
          }
          host.pools.delete(ref.uuid);
          this.#emitObject(ref.hostId, 'storage-pool', ref.uuid, 'undefined');
        }),
      deleteVolume: (ref, signal) =>
        act('deleteVolume', ref, signal, (_host, pool) => {
          if (pool.summary.state !== 'running') {
            throw new LibvirtAdapterError('InvalidState');
          }
          const index = pool.volumes.findIndex(
            (volume) => volume.name === ref.name,
          );
          if (index < 0) throw new LibvirtAdapterError('NotFound');
          const [volume] = pool.volumes.splice(index, 1);
          pool.summary.allocationBytes = Math.max(
            0,
            pool.summary.allocationBytes - (volume.allocationBytes ?? 0),
          );
          pool.summary.availableBytes += volume.allocationBytes ?? 0;
          this.#emitObject(ref.hostId, 'storage-pool', ref.uuid, 'config');
        }),
      createVolume: (ref, spec, signal) =>
        createOrUpload(ref, spec, undefined, signal),
      uploadVolume: (ref, spec, body, signal) =>
        createOrUpload(ref, spec, body, signal),
    };
  }

  /**
   * The `LIBVIRT_NETWORK_LIFECYCLE` view of the fake. Starting an active network
   * and stopping an inactive one are `InvalidState`, as in the adapter.
   */
  get networkLifecyclePort(): LibvirtNetworkLifecyclePort {
    const act = async (
      call: InMemoryLibvirtCall,
      ref: NetworkRef,
      signal: AbortSignal | undefined,
      change: (network: NetworkSummary) => void,
    ) => {
      const host = await this.#read(call, ref.hostId, ref.uuid, signal);
      const network = host.networks.get(ref.uuid.toLowerCase());
      if (!network) throw new LibvirtAdapterError('NotFound');
      change(network);
    };
    return {
      start: (ref, signal) =>
        act('startNetwork', ref, signal, (network) => {
          if (network.state === 'active') {
            throw new LibvirtAdapterError('InvalidState');
          }
          this.startNetwork(ref.hostId, network.uuid);
        }),
      stop: (ref, signal) =>
        act('stopNetwork', ref, signal, (network) => {
          if (network.state === 'inactive') {
            throw new LibvirtAdapterError('InvalidState');
          }
          this.stopNetwork(ref.hostId, network.uuid);
        }),
      setAutostart: (ref, enabled, signal) =>
        // libvirt sends no event for this.
        act('setNetworkAutostart', ref, signal, (network) => {
          network.autostart = enabled;
        }),
      define: async (hostId, definition, signal) => {
        const host = await this.#read(
          'defineNetwork',
          hostId,
          undefined,
          signal,
        );
        return this.#defineNetwork(host, definition);
      },
      remove: (ref, signal) =>
        act('removeNetwork', ref, signal, (network) => {
          if (network.state !== 'inactive') {
            throw new LibvirtAdapterError('InvalidState');
          }
          this.#host(ref.hostId).networks.delete(network.uuid);
          this.#emitObject(ref.hostId, 'network', network.uuid, 'undefined');
        }),
    };
  }

  /**
   * The `LIBVIRT_CONSOLE` view of the fake. It answers with the adapter's
   * console policy over scripted data (`configureConsole`, `changeLiveConsole`).
   * `openVnc` follows the adapter's checks (the run, a socket, the directories)
   * and hands out `useVncEndpoints`' streams after the adapter's own RFB
   * security handshake (the machine's password, the same failures).
   * `openRdp` and `openGuest` check the run and the address and hand out the
   * streams of `useRdpEndpoints` and `useGuestEndpoints` for the best address only.
   */
  get consolePort(): LibvirtConsolePort {
    return {
      getConsoleInfo: (ref, signal) => this.#consoleInfo(ref, signal),
      getRun: (ref, signal) => this.#getRun(ref, signal),
      screenshot: (ref, signal) => this.#screenshot(ref, signal),
      setUpConsole: (ref, signal) => this.#setUpConsole(ref, signal),
      takeClipboard: (ref, signal) => this.#takeClipboard(ref, signal),
      openVnc: (ref, runId, signal) => this.#openVnc(ref, runId, signal),
      openRdp: (ref, runId, address, signal) =>
        this.#openRdp(ref, runId, address, signal),
      openGuest: async (ref, runId, port, signal) => {
        const host = await this.#read(
          'openGuest',
          ref.hostId,
          ref.uuid,
          signal,
        );
        const target = { ref, runId, port, address: null };
        return this.#openPort(host, target, this.#guestEndpoint, signal);
      },
    };
  }

  /**
   * The `LIBVIRT_MACHINE_DEFINITION` view of the fake. It edits a stored
   * definition with the adapter's own XML policy, then reads the machine's
   * facts back from it, so the inventory follows the edit.
   */
  get definitionPort(): LibvirtMachineDefinitionPort {
    return {
      hostDevices: async () => [],
      read: async (ref, signal) => {
        const host = await this.#read(
          'getDefinition',
          ref.hostId,
          ref.uuid,
          signal,
        );
        const machine = this.#storedMachine(host, ref.uuid);
        return this.#definitionOf(machine, this.#definitionXml(machine));
      },
      preview: async (ref, change, signal) => {
        const host = await this.#read(
          'getDefinition',
          ref.hostId,
          ref.uuid,
          signal,
        );
        const machine = this.#storedMachine(host, ref.uuid);
        const xml = this.#definitionXml(machine);
        if (definitionRevision(xml) !== change.expectedRevision)
          return { status: 'stale' };
        const publicXml = xml
          .replace(/\s+passwd=(["']).*?\1/g, '')
          .replace(/<cookies[\s\S]*?<\/cookies>/g, '');
        const base = change.domainXml ?? publicXml;
        if (change.domainXml !== undefined)
          restoreDomainSecrets(xml, publicXml, base);
        const edit = editDefinitionXml(base, change);
        if (edit.errors.length)
          return { status: 'invalid', errors: edit.errors };
        const output = edit.xml ?? base;
        return {
          xml: output,
          definition: {
            ...this.#definitionOf(machine, output),
            revision: change.expectedRevision,
          },
        };
      },
      apply: async (ref, change, signal) => {
        const host = await this.#read(
          'applyDefinition',
          ref.hostId,
          ref.uuid,
          signal,
        );
        const machine = this.#storedMachine(host, ref.uuid);
        if (!machine.detail.persistent) {
          throw new LibvirtAdapterError('Unsupported');
        }
        const xml = this.#definitionXml(machine);
        if (definitionRevision(xml) !== change.expectedRevision) {
          return { status: 'stale' };
        }
        const publicXml = xml
          .replace(/\s+passwd=(["']).*?\1/g, '')
          .replace(/<cookies[\s\S]*?<\/cookies>/g, '');
        const base =
          change.domainXml === undefined
            ? xml
            : restoreDomainSecrets(xml, publicXml, change.domainXml);
        const edit = editDefinitionXml(base, change);
        if (
          change.domainXml !== undefined &&
          edit.xml === null &&
          !edit.errors.length
        )
          edit.xml = base;
        if (edit.errors.length > 0) {
          return { status: 'invalid', errors: edit.errors };
        }
        const running = machine.runId !== null;
        if (edit.xml === null) {
          return {
            status: 'applied',
            definition: this.#definitionOf(machine, xml),
            appliesAt: 'already',
          };
        }
        machine.definitionXml = edit.xml;
        // A shut off machine has the stored definition; a running one keeps its run until it restarts.
        if (!running) this.#adoptDefinition(machine, edit.xml);
        this.#emitMachine(ref.hostId, machine.detail.uuid, 'config');
        return {
          status: 'applied',
          definition: this.#definitionOf(machine, edit.xml),
          appliesAt: running ? 'next-start' : 'already',
        };
      },
      discardDifferences: async (ref, signal) => {
        const host = await this.#read(
          'getDefinition',
          ref.hostId,
          ref.uuid,
          signal,
        );
        const machine = this.#storedMachine(host, ref.uuid);
        if (!machine.detail.persistent) {
          throw new LibvirtAdapterError('Unsupported');
        }
        const xml = this.#definitionXml(machine);
        const running =
          machine.runId === null
            ? xml
            : (machine.runningXml ?? fakeDefinitionXml(machine.detail));
        return {
          revision: definitionRevision(xml),
          differences: runningDifferences(running, xml),
        };
      },
      discardPending: async (ref, expectedRevision, signal) => {
        const host = await this.#read(
          'applyDefinition',
          ref.hostId,
          ref.uuid,
          signal,
        );
        const machine = this.#storedMachine(host, ref.uuid);
        if (!machine.detail.persistent) {
          throw new LibvirtAdapterError('Unsupported');
        }
        const xml = this.#definitionXml(machine);
        if (definitionRevision(xml) !== expectedRevision) {
          return { status: 'stale' };
        }
        if (machine.runId !== null) {
          machine.definitionXml =
            machine.runningXml ?? fakeDefinitionXml(machine.detail);
          this.#emitMachine(ref.hostId, machine.detail.uuid, 'config');
        }
        return {
          status: 'applied',
          definition: this.#definitionOf(machine, this.#definitionXml(machine)),
          appliesAt: 'already',
        };
      },
    };
  }

  /**
   * The `LIBVIRT_MACHINE_INSIGHTS` view of the fake. Pending changes compare
   * the definition the run started with and the stored one with the adapter's
   * own policy; health and guest figures are fixed, plausible values.
   */
  get insightsPort(): LibvirtMachineInsightsPort {
    const load = async (ref: MachineRef, signal?: AbortSignal) => {
      const host = await this.#read(
        'getInsights',
        ref.hostId,
        ref.uuid,
        signal,
      );
      const machine = this.#storedMachine(host, ref.uuid);
      const running = machine.runId !== null;
      const xml = this.#bothSides(machine);
      const changes = xml ? pendingChangesOf(xml.running, xml.next) : [];
      return { machine, running, changes, xml };
    };
    return {
      pendingChanges: async (ref, signal) => {
        const { running, changes, xml } = await load(ref, signal);
        return { running, changes, xml };
      },
      compatibility: async (ref, signal) => {
        const { machine } = await load(ref, signal);
        return compatibilityOf(
          this.#definitionXml(machine),
          fakeDomainCapabilities,
        );
      },
      health: async (ref, signal) => {
        const { machine, running, changes } = await load(ref, signal);
        return {
          running,
          disks: machine.detail.disks.map((disk) => ({
            target: disk.target,
            device: disk.device,
            capacityBytes: disk.source ? 20 * 1024 * MIB : null,
            allocationBytes: disk.source ? 6 * 1024 * MIB : null,
            physicalBytes: disk.source ? 6 * 1024 * MIB : null,
            error: 'none' as const,
          })),
          memory: running
            ? {
                actualBytes: machine.detail.memoryBytes,
                availableBytes: machine.detail.memoryBytes,
                unusedBytes: (machine.detail.memoryBytes ?? 0) / 2,
                usableBytes: (machine.detail.memoryBytes ?? 0) / 2,
                diskCachesBytes: 64 * MIB,
                swapInBytes: 0,
                swapOutBytes: 0,
                majorFaults: 0,
                residentBytes: machine.detail.memoryBytes,
                updatedAtMs: Date.now(),
              }
            : null,
          messages: [],
          pendingChanges: changes.length,
        };
      },
      guest: async (ref, signal) => {
        const { machine, running } = await load(ref, signal);
        return {
          running,
          agent: running ? 'connected' : 'unavailable',
          hostname: running ? machine.detail.name : null,
          os: null,
          timezone: null,
          filesystems: [],
          addresses: running ? this.#guestAddresses(machine) : [],
          readAtMs: Date.now(),
        };
      },
    };
  }

  #guestAddresses(machine: StoredMachine): GuestAddressReport[] {
    const { leases, detail } = machine;
    const addressed = (address: string) => ({
      address,
      prefix: 24,
      family: address.includes(':') ? ('ipv6' as const) : ('ipv4' as const),
    });
    if (leases) {
      const nic = { name: 'vnet0', mac: detail.interfaces[0]?.mac ?? null };
      return [
        {
          source: 'lease',
          status: 'ok',
          interfaces: [{ ...nic, addresses: leases.map(addressed) }],
        },
      ];
    }
    return [
      {
        source: 'agent',
        status: 'ok',
        interfaces: detail.interfaces.map((nic, index) => ({
          name: `eth${index}`,
          mac: nic.mac,
          addresses: [addressed(`192.0.2.${10 + index}`)],
        })),
      },
    ];
  }

  #definitionXml(machine: StoredMachine): string {
    return machine.definitionXml ?? fakeDefinitionXml(machine.detail);
  }

  #definitionOf(machine: StoredMachine, xml: string): MachineDefinition {
    return {
      revision: definitionRevision(xml),
      ...readDefinitionXml(xml),
      persistent: machine.detail.persistent,
      running: machine.runId !== null,
    };
  }

  /** The inventory's view of the machine follows its edited definition. */
  #adoptDefinition(machine: StoredMachine, xml: string): void {
    const facts = readMachineXml(xml);
    machine.detail.vcpus = facts.vcpus;
    machine.detail.memoryBytes = facts.memoryBytes;
    machine.detail.disks = facts.disks;
    machine.detail.interfaces = facts.interfaces;
    machine.detail.graphics = facts.graphics;
  }

  // ---- LIBVIRT_INVENTORY ----

  async readHostSnapshot(hostId: HostId, signal?: AbortSignal) {
    const [machines, networks, pools] = await Promise.all([
      this.#listMachineDetails(hostId, signal),
      this.listNetworks(hostId, signal),
      this.listStoragePools(hostId, signal),
    ]);
    return { machines, networks, pools };
  }

  /**
   * A plausible 4-CPU host whose CPU counters grow by 100 ms of user time and
   * 300 ms of idle time per CPU on every read.
   */
  async readHostResources(
    hostId: HostId,
    signal?: AbortSignal,
  ): Promise<HostResources> {
    const host = await this.#read(
      'readHostResources',
      hostId,
      undefined,
      signal,
    );
    host.resourceReads += 1;
    const cpuCount = 4;
    const elapsedNs = host.resourceReads * 400_000_000 * cpuCount;
    return {
      collectedAtMs: Date.now(),
      cpuCount,
      cpu: {
        userNs: host.resourceReads * 100_000_000 * cpuCount,
        kernelNs: 0,
        idleNs: elapsedNs - host.resourceReads * 100_000_000 * cpuCount,
        iowaitNs: 0,
      },
      memory: {
        totalKib: 16 * 1024 * 1024,
        freeKib: 8 * 1024 * 1024,
        buffersKib: 256 * 1024,
        cachedKib: 2 * 1024 * 1024,
      },
    };
  }

  /** The running configuration and the stored one, or null when there is only one of them. */
  #bothSides(machine: StoredMachine) {
    if (machine.runId === null || !machine.detail.persistent) return null;
    const publicXml = (text: string) =>
      text
        .replace(/\s+passwd=(["']).*?\1/g, '')
        .replace(/<cookies[\s\S]*?<\/cookies>/g, '');
    return {
      running: publicXml(
        machine.runningXml ?? fakeDefinitionXml(machine.detail),
      ),
      next: publicXml(this.#definitionXml(machine)),
    };
  }

  #detailOf(machine: StoredMachine): MachineDetail {
    const xml = this.#bothSides(machine);
    const restartNeeded = xml !== null && needsRestart(xml);
    return {
      ...structuredClone(machine.detail),
      ...(restartNeeded ? { restartNeeded } : {}),
    };
  }

  async #listMachineDetails(hostId: HostId, signal?: AbortSignal) {
    const host = await this.#read(
      'readHostSnapshot',
      hostId,
      undefined,
      signal,
    );
    return [...host.machines.values()].map((machine) =>
      this.#detailOf(machine),
    );
  }

  async getMachine(ref: MachineRef, signal?: AbortSignal) {
    const host = await this.#read('getMachine', ref.hostId, ref.uuid, signal);
    return this.#detailOf(this.#storedMachine(host, ref.uuid));
  }

  async getMachineXml(ref: MachineRef, signal?: AbortSignal) {
    const host = await this.#read(
      'getMachineXml',
      ref.hostId,
      ref.uuid,
      signal,
    );
    const { detail, title, definitionXml } = this.#storedMachine(
      host,
      ref.uuid,
    );
    if (definitionXml !== undefined) return definitionXml;
    // Never carries a console password, like the adapter's XML.
    return [
      `<domain type='kvm'>`,
      `  <name>${detail.name}</name>`,
      `  <uuid>${detail.uuid}</uuid>`,
      title ? `  <title>${title}</title>` : '',
      `  <vcpu>${detail.vcpus ?? 1}</vcpu>`,
      `</domain>`,
    ]
      .filter(Boolean)
      .join('\n');
  }

  async getMachineStats(
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<MachineStats | null> {
    const host = await this.#read(
      'getMachineStats',
      ref.hostId,
      ref.uuid,
      signal,
    );
    return this.#statsOf(this.#storedMachine(host, ref.uuid).detail);
  }

  async listMachineStats(
    hostId: HostId,
    signal?: AbortSignal,
  ): Promise<MachineStatsOfHost[]> {
    const host = await this.#read(
      'listMachineStats',
      hostId,
      undefined,
      signal,
    );
    return [...host.machines.values()].flatMap(({ detail }) => {
      const stats = this.#statsOf(detail);
      return stats ? [{ uuid: detail.uuid, stats }] : [];
    });
  }

  #statsOf(detail: MachineDetail): MachineStats | null {
    if (detail.state !== 'running') return null;
    // Counters grow with the clock, so two samples give a steady, non-zero rate.
    const now = Date.now();
    const seconds = now / 1000;
    const memory = (detail.memoryBytes ?? 1024 * MIB) as number;
    return {
      sampledAtMs: now,
      cpuTimeNs: Math.round(seconds * 0.35 * (detail.vcpus ?? 1) * 1e9),
      vcpus: detail.vcpus,
      memory: {
        currentBytes: memory,
        maximumBytes: memory,
        availableBytes: memory,
        usedBytes: Math.round(memory * 0.4),
        residentBytes: Math.round(memory * 0.5),
      },
      disks: detail.disks.map(({ target }) => ({
        target,
        readBytes: Math.round(seconds * 2 * MIB),
        writeBytes: Math.round(seconds * 0.5 * MIB),
        readRequests: Math.round(seconds * 40),
        writeRequests: Math.round(seconds * 12),
      })),
      interfaces: detail.interfaces.map((_, index) => ({
        target: `vnet${index}`,
        receivedBytes: Math.round(seconds * 120_000),
        sentBytes: Math.round(seconds * 30_000),
        receivedPackets: Math.round(seconds * 90),
        sentPackets: Math.round(seconds * 40),
      })),
    };
  }

  async listNetworks(hostId: HostId, signal?: AbortSignal) {
    const host = await this.#read('listNetworks', hostId, undefined, signal);
    return structuredClone([...host.networks.values()]);
  }

  async getNetworkXml(ref: NetworkRef, signal?: AbortSignal) {
    const host = await this.#read(
      'getNetworkXml',
      ref.hostId,
      ref.uuid,
      signal,
    );
    const network = host.networks.get(ref.uuid.toLowerCase());
    if (!network) throw new LibvirtAdapterError('NotFound');
    return [
      `<network>`,
      `  <name>${network.name}</name>`,
      `  <uuid>${network.uuid}</uuid>`,
      network.forward && network.forward !== 'isolated'
        ? `  <forward mode='${network.forward}'/>`
        : '',
      network.bridge ? `  <bridge name='${network.bridge}'/>` : '',
      `</network>`,
    ]
      .filter(Boolean)
      .join('\n');
  }

  async getStoragePoolXml(ref: StoragePoolRef, signal?: AbortSignal) {
    const host = await this.#read(
      'getStoragePoolXml',
      ref.hostId,
      ref.uuid,
      signal,
    );
    const pool = host.pools.get(ref.uuid.toLowerCase())?.summary;
    if (!pool) throw new LibvirtAdapterError('NotFound');
    return [
      `<pool type='${pool.type ?? 'dir'}'>`,
      `  <name>${pool.name}</name>`,
      `  <uuid>${pool.uuid}</uuid>`,
      ...(pool.path
        ? [`  <target>`, `    <path>${pool.path}</path>`, `  </target>`]
        : []),
      `</pool>`,
    ].join('\n');
  }

  async listStoragePools(hostId: HostId, signal?: AbortSignal) {
    const host = await this.#read(
      'listStoragePools',
      hostId,
      undefined,
      signal,
    );
    return structuredClone(
      [...host.pools.values()].map((pool) => pool.summary),
    );
  }

  async listVolumes(hostId: HostId, poolUuid: string, signal?: AbortSignal) {
    const host = await this.#read('listVolumes', hostId, poolUuid, signal);
    const pool = isMachineUuid(poolUuid)
      ? host.pools.get(poolUuid.toLowerCase())
      : undefined;
    if (!pool) throw new LibvirtAdapterError('NotFound');
    if (pool.summary.state !== 'running') {
      throw new LibvirtAdapterError('InvalidState');
    }
    return structuredClone(pool.volumes);
  }

  // ---- internals ----

  #newDomainId(): number {
    this.#lastDomainId += 1;
    return this.#lastDomainId;
  }

  #runOf(machine: StoredMachine) {
    return machine.runId === null
      ? null
      : { runId: machine.runId, name: machine.detail.name };
  }

  async #consoleInfo(
    ref: MachineRef,
    signal: AbortSignal | undefined,
  ): Promise<MachineConsoleInfo> {
    const host = await this.#read(
      'getConsoleInfo',
      ref.hostId,
      ref.uuid,
      signal,
    );
    const machine = this.#storedMachine(host, ref.uuid);
    const run = this.#runOf(machine);
    const { state } = host;
    if (state.state !== 'connected') {
      throw new LibvirtAdapterError('HostUnavailable');
    }
    return deriveConsoleInfo({
      ref,
      domainId: machine.runId,
      live: factsOfFakeConsole(machine.console.live, run),
      inactive: run ? factsOfFakeConsole(machine.console.inactive, null) : null,
      host: {
        libvirtVersion: state.info.libvirtVersion,
        qemuVersion: state.info.qemuVersion,
      },
      reaches: (path) => this.#reaches(host, path),
    });
  }

  /** An SSH host's sockets are opened on the host itself, wherever they are. */
  #reaches(host: StoredHost, socketPath: string): boolean {
    return (
      host.kind === 'ssh' || isUnderDirs(socketPath, this.#consoleSocketDirs)
    );
  }

  async #getRun(
    ref: MachineRef,
    signal: AbortSignal | undefined,
  ): Promise<MachineRun | null> {
    const host = await this.#read('getRun', ref.hostId, ref.uuid, signal);
    const machine = isMachineUuid(ref.uuid)
      ? host.machines.get(ref.uuid.toLowerCase())
      : undefined;
    if (!machine) return null;
    return { runId: machine.runId, state: machine.detail.state };
  }

  /** A plain blue screen. */
  async #screenshot(
    ref: MachineRef,
    signal: AbortSignal | undefined,
  ): Promise<MachineScreenshot> {
    const host = await this.#read('screenshot', ref.hostId, ref.uuid, signal);
    const machine = this.#storedMachine(host, ref.uuid);
    if (machine.runId === null) throw new LibvirtAdapterError('InvalidState');
    const [width, height] = [64, 40];
    const rgb = Buffer.alloc(width * height * 3, Buffer.from([40, 90, 160]));
    const png = await encodePng(width, height, rgb);
    return { pngBase64: png.toString('base64'), width, height };
  }

  #setUpConsole(
    ref: MachineRef,
    signal: AbortSignal | undefined,
  ): Promise<ConsoleSetupResult> {
    return this.#editConsole('setUpConsole', ref, setUpFakeConsole, signal);
  }

  #takeClipboard(
    ref: MachineRef,
    signal: AbortSignal | undefined,
  ): Promise<ConsoleSetupResult> {
    return this.#editConsole(
      'takeClipboard',
      ref,
      (config, supported) => {
        if (!supported) throw new LibvirtAdapterError('Unsupported');
        return takeFakeClipboard(config);
      },
      signal,
    );
  }

  async #editConsole(
    procedure: 'setUpConsole' | 'takeClipboard',
    ref: MachineRef,
    edit: typeof setUpFakeConsole,
    signal: AbortSignal | undefined,
  ): Promise<ConsoleSetupResult> {
    const host = await this.#read(procedure, ref.hostId, ref.uuid, signal);
    const machine = this.#storedMachine(host, ref.uuid);
    if (!machine.detail.persistent)
      throw new LibvirtAdapterError('Unsupported');
    const { state } = host;
    if (state.state !== 'connected') {
      throw new LibvirtAdapterError('HostUnavailable');
    }
    const supported = vdagentSupported(
      state.info.libvirtVersion,
      state.info.qemuVersion,
    );
    const stored = edit(machine.console.inactive, supported);
    if (stored.changed) {
      machine.console.inactive = stored.config;
      // A shut off machine's definition is what it has.
      if (machine.runId === null) machine.console.live = { ...stored.config };
      this.#emitMachine(ref.hostId, machine.detail.uuid, 'config');
      return { appliesAt: 'next-start' };
    }
    const live =
      machine.runId !== null && edit(machine.console.live, supported).changed;
    return { appliesAt: live ? 'next-start' : 'already' };
  }

  async #openVnc(
    ref: MachineRef,
    runId: number,
    signal: AbortSignal | undefined,
  ): Promise<OpenedVnc> {
    const host = await this.#read('openVnc', ref.hostId, ref.uuid, signal);
    const machine = this.#storedMachine(host, ref.uuid);
    if (machine.runId === null || machine.runId !== runId) {
      throw new LibvirtAdapterError('InvalidState');
    }
    const vnc = factsOfFakeConsole(
      machine.console.live,
      this.#runOf(machine),
    ).vnc;
    if (!vnc || vnc.listen !== 'socket' || vnc.socketPath === null) {
      throw new LibvirtAdapterError('InvalidState');
    }
    if (!this.#reaches(host, vnc.socketPath)) {
      throw new LibvirtAdapterError('Unsupported');
    }
    if (host.kind === 'ssh') this.#checkForwarding(ref.hostId);
    const stream = this.#vncEndpoints({
      ref,
      runId,
      password: vnc.password,
    });
    if (host.kind === 'ssh') this.#countSshChannel(ref.hostId, stream);
    // The adapter's own security phase, so a wrong password fails the same way.
    await authenticateVnc(stream, vnc.password, ref.hostId, signal);
    return { stream, transport: host.kind };
  }

  async #openRdp(
    ref: MachineRef,
    runId: number,
    address: string | null,
    signal: AbortSignal | undefined,
  ): Promise<OpenedGuest> {
    const host = await this.#read('openRdp', ref.hostId, ref.uuid, signal);
    const target = { ref, runId, port: RDP_PORT, address };
    try {
      return await this.#openPort(host, target, this.#rdpEndpoint, signal);
    } catch (error) {
      throw rdpFailureOf(error);
    }
  }

  async #openPort(
    host: StoredHost,
    target: {
      ref: MachineRef;
      runId: number;
      port: number;
      address: string | null;
    },
    endpoint: GuestEndpointFactory,
    signal: AbortSignal | undefined,
  ): Promise<OpenedGuest> {
    const { ref, runId, port, address } = target;
    const machine = this.#storedMachine(host, ref.uuid);
    const checkRun = () => {
      if (machine.runId !== runId)
        throw new LibvirtAdapterError('InvalidState');
    };
    checkRun();
    const known =
      address === null
        ? rdpAddressesOf(this.#guestAddresses(machine))
        : [address];
    const best = known.find((each) => isGuestAddressFor(port, each));
    if (!best) {
      throw new LibvirtAdapterError(
        'NotFound',
        undefined,
        'guest_address_unknown',
      );
    }
    if (host.kind === 'ssh' && this.#refusingForwarding.has(ref.hostId)) {
      throw new LibvirtAdapterError(
        'Denied',
        undefined,
        'console_forwarding_refused',
      );
    }
    const stream = await endpoint({ ref, runId, address: best, port });
    try {
      signal?.throwIfAborted();
      checkRun();
    } catch (error) {
      stream.destroy();
      throw error;
    }
    if (host.kind === 'ssh') this.#countSshChannel(ref.hostId, stream);
    return { stream, transport: host.kind };
  }

  #checkForwarding(hostId: HostId) {
    if (!this.#refusingForwarding.has(hostId)) {
      this.#consoleFailures.delete(hostId);
      return;
    }
    const reason = 'console_forwarding_refused';
    this.#consoleFailures.set(hostId, { reason, at: new Date() });
    throw new LibvirtAdapterError('Denied', undefined, reason);
  }

  #countSshChannel(hostId: HostId, stream: Duplex) {
    this.#sshChannels.set(hostId, (this.#sshChannels.get(hostId) ?? 0) + 1);
    stream.once('close', () =>
      this.#sshChannels.set(hostId, (this.#sshChannels.get(hostId) ?? 1) - 1),
    );
  }

  async #read(
    call: InMemoryLibvirtCall,
    hostId: HostId,
    uuid: string | undefined,
    signal: AbortSignal | undefined,
  ): Promise<StoredHost> {
    signal?.throwIfAborted();
    const host = this.#hosts.get(hostId);
    if (!host) throw new LibvirtAdapterError('NotFound');
    const failure = this.#failures.find(
      (candidate) =>
        candidate.remaining > 0 &&
        (candidate.call === '*' || candidate.call === call) &&
        (candidate.hostId === undefined || candidate.hostId === hostId),
    );
    if (failure) {
      failure.remaining -= 1;
      throw failure.error;
    }
    if (host.state.state !== 'connected') {
      throw new LibvirtAdapterError('HostUnavailable');
    }
    this.calls.push({ call, hostId, ...(uuid ? { uuid } : {}) });
    for (const hold of [...this.#holds]) {
      if (hold.call === call && (!hold.hostId || hold.hostId === hostId)) {
        await hold.gate;
      }
    }
    signal?.throwIfAborted();
    return host;
  }

  #host(hostId: HostId): StoredHost {
    const host = this.#hosts.get(hostId);
    if (!host) throw new LibvirtAdapterError('NotFound');
    return host;
  }

  #storedMachine(host: StoredHost, uuid: string): StoredMachine {
    const machine = isMachineUuid(uuid)
      ? host.machines.get(uuid.toLowerCase())
      : undefined;
    if (!machine) throw new LibvirtAdapterError('NotFound');
    return machine;
  }

  #machine(hostId: HostId, uuid: string): StoredMachine {
    return this.#storedMachine(this.#host(hostId), uuid);
  }

  #network(hostId: HostId, uuid: string): NetworkSummary {
    const network = this.#host(hostId).networks.get(uuid);
    if (!network) throw new LibvirtAdapterError('NotFound');
    return network;
  }

  /** Like libvirt: a name or bridge already in use is refused, the network starts inactive. */
  #defineNetwork(host: StoredHost, definition: NetworkDefinition): string {
    const taken = [...host.networks.values()].some(
      (network) =>
        network.name === definition.name ||
        (definition.bridge !== null && network.bridge === definition.bridge),
    );
    if (taken) throw new LibvirtAdapterError('Failed');
    const uuid = randomUUID();
    host.networks.set(uuid, {
      hostId: host.id,
      uuid,
      name: definition.name,
      state: 'inactive',
      autostart: false,
      forward: definition.forward,
      bridge: definition.bridge ?? `virbr${host.networks.size + 10}`,
      ipRanges: [
        {
          family: 'ipv4',
          address: definition.ipv4.address,
          prefix: definition.ipv4.prefix,
          dhcpRanges: definition.ipv4.dhcp ? [definition.ipv4.dhcp] : [],
        },
      ],
    });
    this.#emitObject(host.id, 'network', uuid, 'defined');
    return uuid;
  }

  #pool(hostId: HostId, uuid: string): StoredPool {
    const pool = this.#host(hostId).pools.get(uuid);
    if (!pool) throw new LibvirtAdapterError('NotFound');
    return pool;
  }

  #expectState(machine: StoredMachine, allowed: MachineState[]): void {
    if (!allowed.includes(machine.detail.state)) {
      throw new LibvirtAdapterError('InvalidState');
    }
  }

  #expectNotShutOff(machine: StoredMachine): void {
    if (machine.detail.state === 'shutoff') {
      throw new LibvirtAdapterError('InvalidState');
    }
  }

  #setState(
    machine: StoredMachine,
    state: MachineState,
    reason: MachineStateReason = stateReasonOf(state),
  ): void {
    machine.detail.state = state;
    machine.detail.stateReason = reason;
    if (state === 'shutoff') {
      machine.runId = null;
      machine.runningXml = undefined;
    } else if (machine.runId === null) {
      // A start: a new run with a new id, whose console is the stored definition.
      machine.runId = this.#newDomainId();
      machine.console.live = { ...machine.console.inactive };
      if (machine.definitionXml !== undefined) {
        this.#adoptDefinition(machine, machine.definitionXml);
      }
      machine.runningXml = this.#definitionXml(machine);
    }
  }

  /** The machine stopped: its event, and its removal when it is transient. */
  #stop(hostId: HostId, machine: StoredMachine, reason: MachineStateReason) {
    const { uuid } = machine.detail;
    this.#setState(machine, 'shutoff', reason);
    this.#emitMachine(hostId, uuid, 'stopped');
    if (!machine.detail.persistent) {
      this.#host(hostId).machines.delete(uuid);
      this.#emitMachine(hostId, uuid, 'undefined');
    }
  }

  #emitMachine(
    hostId: HostId,
    uuid: string,
    change:
      | 'defined'
      | 'undefined'
      | 'started'
      | 'stopped'
      | 'paused'
      | 'resumed'
      | 'config',
  ): void {
    this.#emitObject(hostId, 'machine', uuid, change);
  }

  #emitObject(
    hostId: HostId,
    kind: 'machine' | 'network' | 'storage-pool',
    uuid: string,
    change:
      | 'defined'
      | 'undefined'
      | 'started'
      | 'stopped'
      | 'paused'
      | 'resumed'
      | 'config',
  ): void {
    this.emit({ hostId, kind, uuid, change });
  }

  #summary(host: StoredHost): HostSummary {
    return structuredClone({
      id: host.id,
      name: host.name,
      kind: host.kind,
      enabled: host.enabled,
      agent:
        host.kind === 'agent' && host.state.state === 'connected'
          ? { version: '0.8.0', address: '192.0.2.10', duplicate: null }
          : null,
      openEnrolment: null,
      ssh:
        host.kind === 'ssh'
          ? {
              address: '192.0.2.20',
              port: 22,
              username: 'root',
              pinnedFingerprint: null,
              presentedFingerprint: null,
              keyAuthorized: host.state.state === 'connected',
            }
          : null,
      state: host.state,
    });
  }
}
