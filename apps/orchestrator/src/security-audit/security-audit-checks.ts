import { securityCheckIds } from '@rebroid/core/capabilities/index';
import {
  check,
  type SecurityAuditCheck,
  type SecurityAuditStatus,
} from './contracts/security-audit-check';

export interface SecurityAuditInput {
  /** Null when the engine could not be reached, undefined when the deployment has none. */
  engine:
    | {
        securityOptions: string[];
        cgroupVersion: string | null;
        kernelVersion: string | null;
      }
    | null
    | undefined;
  /** What the orchestrator reads from its own kernel; only meaningful when it is the engine's. */
  host: {
    sameKernel: boolean;
    unprivilegedBpfDisabled: number | null;
    hypervisor: boolean | null;
  };
}

const cgroupVersion = ({ engine }: SecurityAuditInput) => {
  const version = engine?.cgroupVersion?.trim() || null;
  if (!version) return check('cgroup_version', 'unknown');
  return check(
    'cgroup_version',
    version === '1' ? 'attention' : 'in_place',
    version,
  );
};

const engineOption = (engine: SecurityAuditInput['engine'], name: string) =>
  engine?.securityOptions.find((option) =>
    option
      .split(',')
      .some((part) => part.trim().toLowerCase() === `name=${name}`),
  ) ?? null;

const engineSeccomp = ({ engine }: SecurityAuditInput) => {
  if (!engine) return check('engine_seccomp', 'unknown');
  const option = engineOption(engine, 'seccomp');
  if (!option) return check('engine_seccomp', 'attention');
  return check(
    'engine_seccomp',
    option.toLowerCase().includes('profile=unconfined')
      ? 'attention'
      : 'in_place',
    option,
  );
};

const userNamespaces = ({ engine }: SecurityAuditInput) => {
  if (!engine) return check('user_namespaces', 'unknown');
  const option = engineOption(engine, 'userns');
  return check('user_namespaces', option ? 'in_place' : 'review', option);
};

const unprivilegedBpf = ({ host }: SecurityAuditInput) => {
  const value = host.unprivilegedBpfDisabled;
  if (!host.sameKernel || value === null)
    return check('unprivileged_bpf', 'unknown');
  return check(
    'unprivileged_bpf',
    value === 0 ? 'attention' : 'in_place',
    String(value),
  );
};

const hostVirtualization = ({ host }: SecurityAuditInput) => {
  if (!host.sameKernel || host.hypervisor === null)
    return check('host_virtualization', 'unknown');
  return check('host_virtualization', host.hypervisor ? 'in_place' : 'review');
};

const kernelUpdates = ({ engine }: SecurityAuditInput) =>
  check('kernel_updates', 'review', engine?.kernelVersion?.trim() || null);

/** The checks of the engine, when there is one, and of the host. */
export const engineAndHostChecks = (
  input: SecurityAuditInput,
): SecurityAuditCheck[] => [
  ...(input.engine === undefined
    ? []
    : [cgroupVersion(input), engineSeccomp(input), userNamespaces(input)]),
  unprivilegedBpf(input),
  hostVirtualization(input),
  kernelUpdates(input),
];

const statusOrder: Record<SecurityAuditStatus, number> = {
  attention: 0,
  review: 1,
  unknown: 2,
  in_place: 3,
};

/** Most urgent first; checks with the same status keep the order of `securityCheckIds`. */
export const sortSecurityAuditChecks = (checks: SecurityAuditCheck[]) =>
  [...checks].sort(
    (a, b) =>
      statusOrder[a.status] - statusOrder[b.status] ||
      securityCheckIds.indexOf(a.id) - securityCheckIds.indexOf(b.id),
  );
