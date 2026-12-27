/**
 * A list the modules whose runtimes the firewall protects add their targets to
 * when they are constructed.
 */
export const NETWORK_POLICY_TARGETS = Symbol('NETWORK_POLICY_TARGETS');

export interface NetworkPolicyTarget {
  id: string;
  /**
   * The kind of machine the runtime belongs to; absent means `android`. Not
   * named `kind`, because an Android device is passed as it is stored and its
   * own `kind` says something else.
   */
  machineKind?: string;
  containerId: string | null;
  networkName: string;
  networkPolicyEnabled: boolean;
  networkPolicyAllowCidrs: string;
  networkPolicyAllowInternet: boolean;
  networkPolicyRevision: number;
  /** The egress gateway the machine's internet traffic goes through; null is Direct. */
  egressGatewayId: string | null;
  /** The fixed IPv4 address the runtime container was created with, when its network is pinned. */
  networkIp?: string | null;
  /**
   * Whether the runtime may open connections to Rebroid and to the host's own
   * addresses; absent means it may. Only a restricted or routed runtime has a
   * policy that can refuse them.
   */
  reachesRebroid?: boolean;
  /** Whether the runtime may go on when its policy cannot be restored; absent means it may not. */
  runsWithoutFirewall?: boolean;
}

/** A machine with a container whose firewall policy is enforced: restricted, routed or both. */
export interface RestrictedRuntimePolicyTarget extends NetworkPolicyTarget {
  containerId: string;
}

export interface NetworkPolicyTargetsPort {
  /** Machines with a container that are restricted or routed through an egress gateway. */
  findRestrictedRuntimePolicyTargets(
    applicationIds?: string[],
  ): Promise<RestrictedRuntimePolicyTarget[]>;
}
