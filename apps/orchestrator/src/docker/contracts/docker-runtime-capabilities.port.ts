export const DOCKER_RUNTIME_CAPABILITIES = Symbol(
  'DOCKER_RUNTIME_CAPABILITIES',
);

/** Host capabilities that devices observe at runtime and System health reports. */
export interface DockerRuntimeCapabilitiesPort {
  /**
   * Records whether a privileged device could add its per-app ADB rule, which needs the host's
   * `xt_owner` and `xt_addrtype` kernel modules.
   */
  recordAdbAppRule(available: boolean): void;
}
