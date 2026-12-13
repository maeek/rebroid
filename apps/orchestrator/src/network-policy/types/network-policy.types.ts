export interface AppliedNetworkPolicy {
  status: 'applied' | 'skipped' | 'error';
  message: string;
  /**
   * The firewall agent refused the write because it already enforces a newer
   * policy for the app, or a removal fenced this runtime. Its current rules
   * stay in place; repeating the same write cannot succeed.
   */
  stale?: true;
  /** The policy is installed, but the device has no internet through its egress gateway. */
  warning?: string;
}

export interface AllowedDestinations {
  cidrs: string[];
  /** Rebroid's own destinations: the API, the network gateway and the display sidecar. */
  defaultCidrs: string[];
  customCidrs: string[];
  defaultCidrsCount: number;
  unresolvedDefaults: string[];
}

export interface ResolvedDefaultDestinations {
  cidrs: string[];
  unresolved: string[];
}

/** The startup protection a device got before its container starts. */
export interface StartupGuard {
  /** The subnet guard to release once the live policy is in; null when the full policy is already installed. */
  token: string | null;
  warning: string | null;
}
