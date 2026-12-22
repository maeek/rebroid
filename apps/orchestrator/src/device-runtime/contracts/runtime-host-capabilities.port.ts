export const RUNTIME_HOST_CAPABILITIES = Symbol('RUNTIME_HOST_CAPABILITIES');

/** Host capabilities that devices observe at runtime and the Health page reports. */
export interface RuntimeHostCapabilitiesPort {
  /**
   * Records whether a privileged device could add its per-app ADB rule, which needs the host's
   * `xt_owner` and `xt_addrtype` kernel modules.
   */
  recordAdbAppRule(available: boolean): void;
}

export const HOST_BRIDGE_NETWORKING = Symbol('HOST_BRIDGE_NETWORKING');

export interface HostBridgeNetworkingAvailability {
  available: boolean;
  /** Why bridge networking is unavailable; null when available. */
  reason: string | null;
}

/**
 * Whether device traffic can be routed between host bridges: a rootful engine
 * on the host with the bridge driver and resolvable bridge interfaces.
 */
export interface HostBridgeNetworkingPort {
  bridgeNetworking(): Promise<HostBridgeNetworkingAvailability>;
}
