export const EGRESS_GATEWAYS = Symbol('EGRESS_GATEWAYS');

export const egressGatewayStates = [
  'connected',
  'reconnecting',
  'container-stopped',
  'tunnel-down',
  'setup-required',
  'failed',
] as const;

/**
 * `connected`: the VPN container runs and its adapter is healthy.
 * `reconnecting`: the adapter is starting, or unhealthy for less than 30 s.
 * `container-stopped`: the named VPN container is missing or not running.
 * `tunnel-down`: the adapter has been unhealthy for 30 s or more.
 * `setup-required`: the admin must change the VPN container before Rebroid
 * can attach it, such as declaring the egress network in its compose file.
 * `failed`: Rebroid could not set the gateway up; it retries with backoff.
 */
export type EgressGatewayState = (typeof egressGatewayStates)[number];

/** How orchestrator messages name each state. */
export const egressGatewayStateLabels: Record<EgressGatewayState, string> = {
  connected: 'connected',
  reconnecting: 'reconnecting',
  'container-stopped': 'container stopped',
  'tunnel-down': 'tunnel down',
  'setup-required': 'waiting for setup',
  failed: 'failing',
};

/** Why Rebroid cannot attach the egress network to the running VPN container. */
export const egressGatewayProblemCodes = [
  /** The VPN's routes cover every subnet: Docker refuses any new interface while the tunnel is up. */
  'route-conflict',
] as const;

export type EgressGatewayProblemCode =
  (typeof egressGatewayProblemCodes)[number];

export interface EgressGatewayView {
  id: string;
  name: string;
  sourceType: 'container';
  containerName: string;
  /** The container ID last seen for the name; null until the container is found. */
  containerId: string | null;
  /** The VPN container's Compose service, when Compose created it. */
  composeService: string | null;
  state: EgressGatewayState;
  /** What is happening and what to do next; null while connected. */
  stateReason: string | null;
  /** Set while the admin must change the VPN container; see `stateReason`. */
  problem: EgressGatewayProblemCode | null;
  /** The Docker network Rebroid attaches the VPN container to. */
  egressNetworkName: string;
  /** The VPN container's address on the egress network; null until known. */
  gatewayIp: string | null;
  lastExitIp: string | null;
  lastExitCountry: string | null;
  lastTestedAt: string | null;
  /** Managed devices routed through the gateway. */
  deviceCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface EgressGatewaysAvailability {
  available: boolean;
  /** Why gateways cannot route on this host; null when available. */
  reason: string | null;
}

export interface EgressGatewayList {
  availability: EgressGatewaysAvailability;
  gateways: EgressGatewayView[];
}

/** A running container an admin can register as a gateway. */
export interface EgressGatewayCandidate {
  id: string;
  name: string;
  image: string;
  state: string;
}

export interface EgressGatewayExitIpTest {
  exitIp: string;
  /** Country code reported by the exit IP service, when it reports one. */
  country: string | null;
  testedAt: string;
}

/**
 * The gateway half of a device policy's `egress` section. The caller adds the
 * device's own `sourceBridge`.
 */
export interface EgressGatewaySection {
  gatewayId: string;
  /** The VPN container's address on the egress network. */
  gatewayIp: string;
  /** Host bridge interface of the egress network. */
  egressBridge: string;
  /** Policy routing table, from `egressRouteTable(routeTableSlot)`. */
  table: number;
}

/**
 * Re-installs the policies of every device routed through the gateway. Called
 * after the gateway's egress network is (re)created or its gateway IP or bridge
 * changes; the firewall agent only routes through a bridge that exists.
 */
export type EgressRouteReapplier = (gatewayId: string) => Promise<void>;

/** A gateway's name and state, for showing a device's route. */
export interface EgressGatewayRouteSummary {
  id: string;
  name: string;
  state: EgressGatewayState;
}

/** A managed device that uses an egress gateway. */
export interface EgressGatewayDevice {
  id: string;
  name: string;
}

/**
 * The device module's view of stored routes. Registered by the device module,
 * which depends on this one.
 */
export interface EgressRoutedDevicesSource {
  /** Devices routed through the gateway, or through any gateway when none is given. */
  listRouted(gatewayId?: string): Promise<EgressGatewayDevice[]>;
  /** Routed device counts by gateway id; gateways without devices are absent. */
  countRouted(): Promise<Map<string, number>>;
  /** The devices that still exist among the ids. */
  findDevices(ids: readonly string[]): Promise<EgressGatewayDevice[]>;
}

/**
 * Ids of devices that a pending automation run restore will route back
 * through the gateway, or through any gateway when none is given. Registered
 * by automations.
 */
export type EgressPendingRestoresSource = (
  gatewayId?: string,
) => Promise<string[]>;

/** The egress gateway module's public API. Platform-admin only; callers authorize. */
export interface EgressGatewaysPort {
  list(): Promise<EgressGatewayList>;
  /** Null when no gateway has this id. */
  getGateway(id: string): Promise<EgressGatewayView | null>;
  /** Names and states by id, without counting devices; unknown ids are absent. */
  describeGateways(
    ids: readonly string[],
  ): Promise<Map<string, EgressGatewayRouteSummary>>;
  /** Exact id, else exact name; null when neither matches. */
  findGateway(idOrName: string): Promise<EgressGatewayView | null>;
  getAvailability(): Promise<EgressGatewaysAvailability>;
  listCandidates(): Promise<EgressGatewayCandidate[]>;
  /** Attaches the container to a new egress network and starts its adapter. */
  create(input: {
    name: string;
    containerName: string;
  }): Promise<EgressGatewayView>;
  /**
   * Renames the gateway, moves it to another VPN container, or both. A move
   * detaches the previous container and attaches the new one with the same
   * address, so routed devices never fall back to a direct route.
   */
  update(
    id: string,
    input: { name?: string; containerName?: string },
  ): Promise<EgressGatewayView>;
  /**
   * Refused with `egress_gateway_in_use` while devices use the gateway or a
   * pending run restore would route a device back through it.
   */
  delete(id: string): Promise<void>;
  /** Asks the exit IP service through the gateway and stores the answer. Runs only on request. */
  testConnection(id: string): Promise<EgressGatewayExitIpTest>;
  /**
   * Routing values for a device using the gateway. Null when the gateway does
   * not exist or has no address yet: the caller must keep the device without
   * internet rather than route it directly.
   */
  resolveEgressSection(gatewayId: string): Promise<EgressGatewaySection | null>;
  /** Returns a function that removes the reapplier. */
  registerRouteReapplier(reapplier: EgressRouteReapplier): () => void;
  /** Returns a function that removes the source. */
  registerRoutedDevices(source: EgressRoutedDevicesSource): () => void;
  /** Returns a function that removes the source. */
  registerPendingRestores(source: EgressPendingRestoresSource): () => void;
}
