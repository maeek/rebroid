/**
 * `attention`: a known weakness is present. `review`: depends on the deployment and cannot be
 * verified here. `in_place`: the measure was detected. `unknown`: the value could not be read.
 * No status claims that a deployment is secure.
 */
export const securityAuditStatuses = [
  'attention',
  'review',
  'in_place',
  'unknown',
] as const;
export type SecurityAuditStatus = (typeof securityAuditStatuses)[number];

export const securityAuditCheckIds = [
  'container_profile',
  'container_security_options',
  'device_mappings',
  'cgroup_namespace',
  'cgroup_version',
  'engine_seccomp',
  'user_namespaces',
  'unprivileged_bpf',
  'host_virtualization',
  'host_gpu',
  'kernel_updates',
  'vm_host_key_pinning',
  'vm_host_key_storage',
  'vm_ssh_access',
  'vm_console_limits',
] as const;
export type SecurityAuditCheckId = (typeof securityAuditCheckIds)[number];

export interface SecurityAuditCheck {
  id: SecurityAuditCheckId;
  status: SecurityAuditStatus;
  /** The raw value the status is based on, such as a profile name or a sysctl value. */
  observed: string | null;
}

export const check = (
  id: SecurityAuditCheckId,
  status: SecurityAuditStatus,
  observed: string | null = null,
): SecurityAuditCheck => ({ id, status, observed });
