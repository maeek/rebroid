export const ANDROID_APPS_RUNTIME_INVENTORY = Symbol(
  'ANDROID_APPS_RUNTIME_INVENTORY',
);

export interface NetworkPolicyTarget {
  id: string;
  containerId: string | null;
  networkName: string;
  networkPolicyEnabled: boolean;
  networkPolicyAllowCidrs: string;
  networkPolicyAllowInternet: boolean;
  networkPolicyRevision: number;
  /** The egress gateway the device's internet traffic goes through; null is Direct. */
  egressGatewayId: string | null;
  /** The fixed IPv4 address the runtime container was created with, when its network is pinned. */
  networkIp?: string | null;
}

/** A device with a container whose firewall policy is enforced: restricted, routed or both. */
export interface RestrictedRuntimePolicyTarget extends NetworkPolicyTarget {
  containerId: string;
}

export interface AndroidAppsRuntimeInventoryPort {
  findExistingIds(applicationIds: string[]): Promise<ReadonlySet<string>>;
  /** Devices with a container that are restricted or routed through an egress gateway. */
  findRestrictedRuntimePolicyTargets(
    applicationIds?: string[],
  ): Promise<RestrictedRuntimePolicyTarget[]>;
}
