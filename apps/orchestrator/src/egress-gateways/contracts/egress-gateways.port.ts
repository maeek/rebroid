export const EGRESS_GATEWAYS = Symbol('EGRESS_GATEWAYS');

/**
 * `connected`: the VPN container runs and its adapter is healthy.
 * `reconnecting`: the adapter is starting, or unhealthy for less than 30 s.
 * `container-stopped`: the named VPN container is missing or not running.
 * `tunnel-down`: the adapter has been unhealthy for 30 s or more.
 * `setup-required`: the admin must change the VPN container before Rebroid
 * can attach it, such as declaring the egress network in its compose file.
 * `failed`: Rebroid could not set the gateway up; it retries with backoff.
 */
export type EgressGatewayState =
  | 'connected'
  | 'reconnecting'
  | 'container-stopped'
  | 'tunnel-down'
  | 'setup-required'
  | 'failed';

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
export type EgressGatewayProblemCode =
  /** The VPN's routes cover every subnet: Docker refuses any new interface while the tunnel is up. */
  | 'route-conflict'
  /** Rebroid could not put back the tunnel routes it moved aside to attach the network; restart the container. */
  | 'routes-not-restored';

export interface EgressGatewayView {
  id: string;
  name: string;
  sourceType: 'container';
  containerName: string;
  /** The container ID last seen for the name; null until the container is found. */
  containerId: string | null;
  /** The VPN container's Compose service, when Compose created it. */
  composeService: string | null;
  /**
   * The VPN container's other networks as its compose file names them, for
   * the compose snippet; empty until the container is found.
   */
  composeNetworks: EgressGatewayComposeNetwork[];
  /**
   * Re-attach the VPN container by itself when a recreate or restart brings
   * it up without the egress network; see `EgressGateway.keepAttached`.
   */
  keepAttached: boolean;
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

export interface EgressGatewayComposeNetwork {
  name: string;
  /** Not part of the container's Compose project: the file declares it as external. */
  external: boolean;
}

/** A container that shares the VPN container's network namespace. */
interface EgressGatewayDependentContainer {
  id: string;
  name: string;
  running: boolean;
}

/** What attaching or rebuilding does to the VPN container, for the confirmation. */
export interface EgressGatewayAttachPlan {
  containerName: string;
  /** False when no container has the name. */
  containerFound: boolean;
  containerRunning: boolean;
  /** Whether the VPN container is attached to the egress network now. */
  attached: boolean;
  /**
   * Whether the VPN container runs, is not attached, and its tunnel routes
   * made Docker refuse the network: attaching adjusts those routes for a
   * moment, or restarts the container when that does not work.
   */
  routeConflict: boolean;
  /** Containers that share its network namespace; a restart restarts the running ones after it. */
  dependents: EgressGatewayDependentContainer[];
  egressNetworkName: string;
  /** Why a rebuild recreates the egress network; null when it is fine or missing. */
  networkProblem: string | null;
}

export interface EgressGatewayAttachResult {
  gateway: EgressGatewayView;
  /** `none`: attached already; `route-split`: attached without a restart; `restart`: the container was restarted. */
  method: 'none' | 'route-split' | 'restart';
  /** Containers sharing the VPN container's network that Rebroid restarted. */
  restarted: string[];
  /** Containers sharing its network that could not be restarted, with why. */
  notRestarted: Array<{ name: string; reason: string }>;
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

/** What uses an egress gateway: a managed device, unless it has a kind. */
export interface EgressGatewayDevice {
  id: string;
  name: string;
  /** A container workspace, or the template that others start from. */
  kind?: 'container' | 'workspace';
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
  /** The gateway's name or state changed, which its devices show as their route. */
  routeChanged(gatewayId: string): Promise<void>;
}

/**
 * Ids of devices that a pending automation run restore will route back
 * through the gateway, or through any gateway when none is given. Registered
 * by automations.
 */
export type EgressPendingRestoresSource = (
  gatewayId?: string,
) => Promise<string[]>;

/**
 * Who asks for a change. An API token cannot use a container of Rebroid's own
 * project, which a person in the console can.
 */
export interface EgressGatewayChange {
  byApiToken?: boolean;
}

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
  listCandidates(): Promise<EgressGatewayCandidate[]>;
  /** Attaches the container to a new egress network and starts its adapter. */
  create(
    input: { name: string; containerName: string },
    change?: EgressGatewayChange,
  ): Promise<EgressGatewayView>;
  /**
   * Renames the gateway, moves it to another VPN container, or both. A move
   * detaches the previous container and attaches the new one with the same
   * address, so routed devices never fall back to a direct route. Changing
   * `keepAttached` applies from the container's next recreate or restart.
   */
  update(
    id: string,
    input: { name?: string; containerName?: string; keepAttached?: boolean },
    change?: EgressGatewayChange,
  ): Promise<EgressGatewayView>;
  /** What `attach` and `rebuild` would do to the VPN container and its neighbours. */
  getAttachPlan(id: string): Promise<EgressGatewayAttachPlan>;
  /**
   * Attaches the egress network to a running VPN container whose tunnel routes
   * make Docker refuse it, then starts the adapter. By default it adjusts the
   * tunnel's routes for a moment and restarts nothing; refused with
   * `conflict` and `restartAvailable` when that does not work. With `restart`
   * it stops the container, attaches the network, starts it and restarts the
   * containers that share its network. Optionally sets `keepAttached`, which
   * is stored only once the attach worked.
   */
  attach(
    id: string,
    input: { keepAttached?: boolean; restart?: boolean },
    change?: EgressGatewayChange,
  ): Promise<EgressGatewayAttachResult>;
  /**
   * Removes the adapter, recreates a misconfigured egress network, attaches the
   * VPN container again (adjusting its tunnel routes for a moment when needed)
   * and starts the adapter. Refused with `conflict` and `restartRequired` when
   * attaching needs a restart that `allowRestart` does not allow.
   */
  rebuild(
    id: string,
    input: { allowRestart?: boolean },
    change?: EgressGatewayChange,
  ): Promise<EgressGatewayAttachResult>;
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
