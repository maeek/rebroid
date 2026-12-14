export const DOCKER_EGRESS_ADAPTER = Symbol('DOCKER_EGRESS_ADAPTER');

export interface DockerEgressAdapterRequest {
  gatewayId: string;
  /** The VPN container whose network namespace the adapter joins. */
  vpnContainerId: string;
  /** MAC of the VPN container's egress-network interface. */
  egressMac: string;
  /** Egress network IPv4 CIDR. */
  egressSubnet: string;
  /** Egress network gateway, the host bridge address. */
  egressHostIp: string;
  /** MACs of every Docker-managed interface of the VPN container, egress included. */
  dockerMacs: string[];
  checkIntervalSeconds?: number;
  signal?: AbortSignal;
}

type DockerEgressAdapterRoute = 'tunnel' | 'docker' | 'none';

/** The adapter's `/run/egress-adapter/status.json`. */
export interface DockerEgressAdapterStatus {
  rules: boolean;
  route: DockerEgressAdapterRoute;
  /** Replies to the egress network leave the tunnel side through the egress interface. */
  replyRoute: boolean;
  forwarding: boolean;
  checkedAt: string;
}

export interface DockerEgressAdapterHealth {
  containerId: string | null;
  state: 'missing' | 'running' | 'stopped';
  /** The image HEALTHCHECK verdict; null when the engine reports none. */
  health: 'starting' | 'healthy' | 'unhealthy' | null;
  /** The status file; null when the adapter is not running or it is unreadable. */
  status: DockerEgressAdapterStatus | null;
  /** The container whose network namespace the adapter shares. */
  vpnContainerId: string | null;
  /** Why a stopped adapter stopped: its exit code and last output; null otherwise. */
  exit: { code: number | null; output: string | null } | null;
}

export interface DockerEgressExitIp {
  ip: string;
  country: string | null;
}

export interface DockerEgressRouteHelperRequest {
  gatewayId: string;
  /** The VPN container whose main routing table the helper reads or changes. */
  vpnContainerId: string;
  /** `routes` prints the main table; `route-apply` adds, deletes and flushes routes. */
  command: 'routes' | 'route-apply';
  /** For `route-apply`: ROUTE_ADD, ROUTE_DELETE, ROUTE_FLUSH_PROTO. */
  env?: Record<string, string>;
  timeoutMs?: number;
}

export interface DockerEgressAdapterPort {
  /** `<resource prefix>-egress-adapter-<gateway id short>`. */
  adapterContainerName(gatewayId: string): string;
  /** Pulls the adapter image when missing or outdated. */
  ensureImage(signal?: AbortSignal): Promise<void>;
  /** Replaces the gateway's adapter with one in the VPN container's network namespace. */
  runAdapter(
    request: DockerEgressAdapterRequest,
  ): Promise<{ containerId: string }>;
  /** Missing is not an error. */
  removeAdapter(gatewayId: string): Promise<void>;
  /** Gateway ids of this stack's adapters, to find ones no gateway owns any more. */
  listAdapterGatewayIds(): Promise<string[]>;
  readHealth(
    gatewayId: string,
    options?: { signal?: AbortSignal },
  ): Promise<DockerEgressAdapterHealth>;
  /**
   * Runs the adapter image once as a route helper in the VPN container's
   * namespace, with NET_ADMIN only, and returns what it printed. Throws with
   * its last error line when it fails or does not finish in time; the time
   * covers creating and starting it too.
   */
  runRouteHelper(request: DockerEgressRouteHelperRequest): Promise<string>;
  /**
   * Removes this stack's route helpers that a crash left behind, never one
   * that runs now, and returns their gateway ids.
   */
  removeStaleRouteHelpers(): Promise<string[]>;
  /** Runs `egress-adapter exit-ip <url>` in the adapter. */
  testExitIp(
    gatewayId: string,
    url: string,
    options?: { timeoutMs?: number; signal?: AbortSignal },
  ): Promise<DockerEgressExitIp>;
}
