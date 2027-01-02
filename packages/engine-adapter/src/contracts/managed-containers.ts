import type { ManagedOwner } from './resource-labels';

/** As the engine's API writes it. */
export interface HostDeviceMapping {
  PathOnHost: string;
  PathInContainer: string;
  CgroupPermissions: string;
}

/** A container Rebroid runs for a machine of some kind. */
export interface ManagedContainerSpec {
  owner: ManagedOwner;
  name: string;
  image: string;
  command?: string[];
  env: string[];
  /** Ports the container listens on. None is published on the host. */
  exposedTcpPorts: number[];
  labels?: Record<string, string>;
  /** The only network it joins, on a fixed address when one is given. */
  network: { name: string; ipv4?: string | null };
  /** The DNS servers it asks, in place of the host's. */
  dnsServers?: string[];
  volumes: { name: string; target: string }[];
  memoryBytes?: number;
  cpus?: number;
  disableIpv6?: boolean;
  requiredDevices: HostDeviceMapping[];
  /** Left out when the host does not have them. */
  optionalDevices: HostDeviceMapping[];
  securityOptions: string[];
  shmBytes?: number;
  pidsLimit?: number;
  capDrop?: string[];
  capAdd?: string[];
  /** `maxSize` is in the engine's notation, such as `10m`. */
  logLimit?: { maxSize: string; maxFiles: number };
}

export interface ManagedContainerNetwork {
  name: string;
  /** An IPv4 subnet in CIDR notation. */
  subnet: string;
  gateway: string;
}

export interface ManagedContainerState {
  containerId: string;
  /** Null when it never ran. */
  startedAt: string | null;
  running: boolean;
  /** Its IPv4 address, or null while it has none. */
  address: string | null;
  /** The digest its image was named by, or null when it was named by a tag only. */
  imageDigest: string | null;
  /** May hold secrets, so never log it or put it in an answer. */
  env: string[];
}

export interface ManagedContainerListing {
  /** The id of the machine it belongs to. */
  ownerId: string;
  containerId: string;
  name: string;
  running: boolean;
}

/** Another network on the engine's host already uses addresses of the subnet. */
export class SubnetInUseError extends Error {
  constructor(
    readonly subnet: string,
    options?: ErrorOptions,
  ) {
    super(`The subnet ${subnet} is already in use.`, options);
    this.name = 'SubnetInUseError';
  }
}

/**
 * The container, network and volumes of one machine. Every method finds them by
 * the labels Rebroid gave them and checks the owner's kind and id and this
 * installation's prefix, so nothing of another machine, installation or tool is
 * used or changed. While the engine is silent they fail with an error that
 * `isEngineUnavailable` recognizes, and never report a resource as gone.
 */
export interface ManagedContainersPort {
  /**
   * Creates the container without starting it and returns its id. A container of
   * the same owner that has the name already is kept as it is. The image, the
   * network and the volumes must exist. With a memory limit it gets no swap.
   */
  create(spec: ManagedContainerSpec): Promise<string>;
  /** Fails with `not_found` when the owner has no container. */
  start(owner: ManagedOwner): Promise<void>;
  stop(owner: ManagedOwner, timeoutSeconds: number): Promise<void>;
  /** Stops and removes the container, with what it wrote outside the volumes of its spec, and keeps those. */
  remove(owner: ManagedOwner): Promise<void>;
  /** Null only when the engine answered that the owner has no container. */
  inspect(owner: ManagedOwner): Promise<ManagedContainerState | null>;
  list(kind: string): Promise<ManagedContainerListing[]>;
  /**
   * Creates an IPv4 bridge network, or keeps the owner's network of that name
   * and subnet. Throws `SubnetInUseError` when the subnet is taken.
   */
  createNetwork(
    owner: ManagedOwner,
    network: ManagedContainerNetwork,
  ): Promise<void>;
  /** Removes the owner's networks. Its container must be gone. */
  removeNetwork(owner: ManagedOwner): Promise<void>;
  /** Creates the volume, or keeps the owner's volume of that name. */
  createVolume(owner: ManagedOwner, name: string): Promise<void>;
  /** Removes the volume and its data. */
  removeVolume(owner: ManagedOwner, name: string): Promise<void>;
}
