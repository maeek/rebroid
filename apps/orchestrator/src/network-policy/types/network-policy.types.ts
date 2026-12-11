export interface AppliedNetworkPolicy {
  status: 'applied' | 'skipped' | 'error';
  message: string;
  /**
   * The firewall agent refused the write because it already enforces a newer
   * policy for the app, or a removal fenced this runtime. Its current rules
   * stay in place; repeating the same write cannot succeed.
   */
  stale?: true;
}

export interface AllowedDestinations {
  cidrs: string[];
  customCidrs: string[];
  defaultCidrsCount: number;
  unresolvedDefaults: string[];
}

export interface ResolvedDefaultDestinations {
  cidrs: string[];
  unresolved: string[];
}
