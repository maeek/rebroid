export const DOCKER_EGRESS_NETWORKS = Symbol('DOCKER_EGRESS_NETWORKS');

/**
 * Docker refused to add the egress interface to a running container because
 * a route in its namespace covers the address, such as OpenVPN's
 * `redirect-gateway def1` routes 0.0.0.0/1 and 128.0.0.0/1. Docker accepts the
 * network when the container is created or stopped, before the tunnel adds
 * its routes.
 */
export class EgressRouteConflictError extends Error {
  constructor(
    readonly networkName: string,
    readonly address: string,
    /** The conflicting route as Docker reported it, such as `128.0.0.0/1 via 10.7.7.1`; null when unreadable. */
    readonly route: string | null,
    options?: ErrorOptions,
  ) {
    super(
      `The VPN container's route ${route ?? 'table'} covers ${address}, so Docker cannot attach network ${networkName} while the tunnel is up.`,
      options,
    );
    this.name = 'EgressRouteConflictError';
  }
}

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
  /** The `com.docker.compose.service` label; null when Compose did not create it. */
  composeService: string | null;
  /**
   * The container's other Docker networks as its compose file names them: a
   * project network without the `<project>_` prefix, any other network by its
   * full name with `external` set. Egress networks are left out.
   */
  composeNetworks: DockerComposeNetwork[];
  /** Every Docker network the container is attached to, by name, egress networks included. */
  networkNames: string[];
}

export interface DockerComposeNetwork {
  name: string;
  /** Not created by the container's Compose project, so the file declares it as external. */
  external: boolean;
}

/** A container that shares another container's network namespace. */
export interface DockerNamespaceDependent {
  id: string;
  name: string;
  running: boolean;
}

/** One of this stack's egress networks, from its labels. */
export interface DockerEgressNetworkSummary {
  name: string;
  gatewayId: string;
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
   * Attaches a container with a fixed IPv4 address and returns its
   * Docker-managed interfaces (none for host or shared network modes). A
   * container already on the network keeps its attachment and address, for
   * example one its compose file declares; its interface reports the address.
   * A stopped container is attached for its next start. Throws
   * `EgressRouteConflictError` when the running container's routes cover the
   * address.
   */
  attachContainer(
    containerId: string,
    networkName: string,
    ipv4: string,
  ): Promise<DockerContainerInterface[]>;
  /** This stack's egress networks, to find ones no gateway owns or uses any more. */
  listEgressNetworks(): Promise<DockerEgressNetworkSummary[]>;
  /**
   * Why the gateway's existing network cannot serve it, such as a subnet
   * without a pinned range or another host bridge name; null when it is fine
   * or missing. Throws for a network of that name the gateway does not own.
   */
  egressNetworkProblem(
    request: DockerEgressNetworkRequest,
  ): Promise<string | null>;
  /**
   * Containers whose network mode joins this container's namespace
   * (`container:<id or name>`, as Compose's `network_mode: service:<name>`
   * becomes), Rebroid-managed ones such as the egress adapter left out.
   */
  listNamespaceDependents(
    containerId: string,
    containerName: string,
  ): Promise<DockerNamespaceDependent[]>;
  /** Stops within `timeoutSeconds` before Docker kills it. Stopped already is not an error. */
  stopContainer(containerId: string, timeoutSeconds: number): Promise<void>;
  /** Running already is not an error. */
  startContainer(containerId: string): Promise<void>;
  restartContainer(containerId: string, timeoutSeconds: number): Promise<void>;
  /** Missing container, network or attachment is not an error. */
  detachContainer(containerId: string, networkName: string): Promise<void>;
  /** Host bridge interface of any bridge network, or null when unresolvable or missing. */
  getBridgeInterface(networkName: string): Promise<string | null>;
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
