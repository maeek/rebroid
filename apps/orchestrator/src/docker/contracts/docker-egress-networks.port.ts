export const DOCKER_EGRESS_NETWORKS = Symbol('DOCKER_EGRESS_NETWORKS');

export interface DockerEgressNetworkRequest {
  gatewayId: string;
  /** From `egressNetworkName(gatewayId)`. */
  networkName: string;
  /** Host bridge interface name, from `egressBridgeName(routeTableSlot)`. */
  bridgeName: string;
}

/** A gateway's IPv4-only egress network with a pinned subnet. */
export interface DockerEgressNetwork {
  id: string;
  name: string;
  /** IPv4 CIDR, for the adapter's `EGRESS_SUBNET`. */
  subnet: string;
  /** The network's gateway, the host bridge address (`EGRESS_HOST_IP`). */
  hostIp: string;
  /** The fixed address reserved for the VPN container (the policy's `gatewayIp`). */
  vpnContainerIp: string;
  /** Host bridge interface, or null when the engine does not report one. */
  bridgeInterface: string | null;
}

/** One Docker-managed interface of a container. */
export interface DockerContainerInterface {
  networkName: string;
  /** Lower-case MAC address. */
  mac: string;
  ip: string | null;
}

export interface DockerEgressSourceContainer {
  id: string;
  name: string;
  image: string;
  /** Docker's state, such as `running`, `exited` or `created`. */
  state: string;
  running: boolean;
}

export interface DockerEgressCandidateContainer {
  id: string;
  name: string;
  image: string;
  state: string;
}

export type DockerContainerWatchEvent =
  /** The watch (re)subscribed: events may have been missed, so re-read state. */
  | { type: 'resync'; at: string }
  | {
      type: 'container';
      action: 'create' | 'start' | 'die' | 'destroy';
      containerId: string;
      at: string;
    }
  | {
      type: 'network';
      action: 'connect' | 'disconnect';
      containerId: string;
      networkId: string;
      networkName: string | null;
      at: string;
    };

export interface DockerEgressNetworksPort {
  /** `<resource prefix>-egress-<gateway id short>`. */
  egressNetworkName(gatewayId: string): string;
  /** `rbeg<slot>`, at most 15 characters. */
  egressBridgeName(routeTableSlot: number): string;
  /**
   * Creates the egress network, or returns it when this gateway's network
   * already exists. Refuses a network of that name that another gateway or
   * tool owns.
   */
  createEgressNetwork(
    request: DockerEgressNetworkRequest,
  ): Promise<DockerEgressNetwork>;
  /** The egress network, or null when missing. */
  inspectEgressNetwork(
    networkName: string,
  ): Promise<DockerEgressNetwork | null>;
  /** Detaches every container and removes the network. Missing is not an error. */
  removeEgressNetwork(networkName: string, gatewayId: string): Promise<void>;
  /**
   * Attaches a container with a fixed IPv4 address. Already attached with that
   * address is not an error; attached with another address is re-attached.
   */
  attachContainer(
    containerId: string,
    networkName: string,
    ipv4: string,
  ): Promise<void>;
  /** Missing container, network or attachment is not an error. */
  detachContainer(containerId: string, networkName: string): Promise<void>;
  /** Host bridge interface of any bridge network, or null when unresolvable or missing. */
  getBridgeInterface(networkName: string): Promise<string | null>;
  /** The container's Docker-managed interfaces; empty for host or shared network modes. */
  getContainerInterfaces(
    containerId: string,
  ): Promise<DockerContainerInterface[]>;
  /** Exact name match, running or not. */
  findContainerByName(
    name: string,
  ): Promise<DockerEgressSourceContainer | null>;
  /**
   * Running containers a gateway can use: not Rebroid-managed, not Rebroid's
   * own services, and on Docker networks (not host or another container's).
   */
  listCandidateContainers(): Promise<DockerEgressCandidateContainer[]>;
  /**
   * Follows engine events for the container with this name: create, start,
   * die, destroy, and network connect and disconnect. The listener first gets
   * `resync`, and again after every reconnect. Returns an unsubscribe.
   */
  watchContainerEvents(
    containerName: string,
    listener: (event: DockerContainerWatchEvent) => void,
  ): () => void;
}
