import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { VIRTUAL_MACHINES_FEATURE } from '../../feature-flags/feature-flag.registry';
import {
  LIBVIRT_HOSTS,
  type LibvirtHostsPort,
} from '../../libvirt/contracts/libvirt-hosts.port';
import {
  check,
  type SecurityAuditCheck,
} from '../../security-audit/contracts/security-audit-check';
import {
  SECURITY_AUDIT_CONTRIBUTIONS,
  type SecurityAuditContribution,
} from '../../security-audit/contracts/security-audit-contribution.port';

export interface VirtualMachinesSecurityInput {
  /** The libvirt hosts Rebroid reaches over SSH. */
  sshHosts: {
    username: string;
    /** A host key is pinned. Otherwise the first connect pins whatever key the host presents. */
    pinned: boolean;
    /** The host presented a key other than the pinned one. */
    keyChanged: boolean;
    /** The host's sealed private key could not be opened with the keyring. */
    keyUnavailable: boolean;
  }[];
  console: {
    maxPerMachine: number;
    maxPerUser: number;
    maxSessions: number;
    /** Null is no limit, here and below. */
    idleMinutes: number | null;
    maxHours: number | null;
  };
}

/** Absent without SSH hosts: there is no SSH trust to check. */
const vmHostKeyPinning = ({
  sshHosts: hosts,
}: VirtualMachinesSecurityInput) => {
  if (hosts.length === 0) return [];
  const changed = hosts.filter((host) => host.keyChanged).length;
  const unpinned = hosts.filter((host) => !host.pinned).length;
  if (changed > 0)
    return [
      check('vm_host_key_pinning', 'attention', `${changed}/${hosts.length}`),
    ];
  if (unpinned > 0)
    return [
      check('vm_host_key_pinning', 'review', `${unpinned}/${hosts.length}`),
    ];
  return [
    check('vm_host_key_pinning', 'in_place', `${hosts.length}/${hosts.length}`),
  ];
};

const vmHostKeyStorage = ({
  sshHosts: hosts,
}: VirtualMachinesSecurityInput) => {
  if (hosts.length === 0) return [];
  const unavailable = hosts.filter((host) => host.keyUnavailable).length;
  return [
    check(
      'vm_host_key_storage',
      unavailable > 0 ? 'attention' : 'in_place',
      unavailable > 0 ? `${unavailable}/${hosts.length}` : null,
    ),
  ];
};

/**
 * Whether each host's `authorized_keys` entry carries `restrict` and the
 * forced `virt-ssh-helper` command cannot be read from here, so it is always
 * a review. The observed value lists the SSH users, since a shared or root
 * account makes the restriction matter more.
 */
const vmSshAccess = ({ sshHosts: hosts }: VirtualMachinesSecurityInput) => {
  if (hosts.length === 0) return [];
  const users = [...new Set(hosts.map((host) => host.username))].sort();
  return [check('vm_ssh_access', 'review', users.join(', '))];
};

/** The time limits are not rated: access to an open console is checked again every few seconds. */
const consoleLimitCeilings = {
  maxPerUser: 16,
  maxPerMachine: 16,
};

const vmConsoleLimits = ({ console: limits }: VirtualMachinesSecurityInput) => {
  const loose = (
    Object.keys(consoleLimitCeilings) as (keyof typeof consoleLimitCeilings)[]
  ).filter((key) => limits[key] > consoleLimitCeilings[key]);
  return [
    check(
      'vm_console_limits',
      loose.length > 0 ? 'review' : 'in_place',
      [
        limits.idleMinutes === null
          ? 'no idle limit'
          : `${limits.idleMinutes} min idle`,
        limits.maxHours === null ? 'no time limit' : `${limits.maxHours} h`,
        `${limits.maxPerUser} per user`,
      ].join(', '),
    ),
  ];
};

export const virtualMachinesSecurityChecks = (
  input: VirtualMachinesSecurityInput,
): SecurityAuditCheck[] => [
  ...vmHostKeyPinning(input),
  ...vmHostKeyStorage(input),
  ...vmSshAccess(input),
  ...vmConsoleLimits(input),
];

/** The trust in SSH hosts and the console limits, from memory and config. */
@Injectable()
export class VirtualMachinesSecurityAuditContribution implements SecurityAuditContribution {
  readonly feature = VIRTUAL_MACHINES_FEATURE;

  constructor(
    @Inject(LIBVIRT_HOSTS) private readonly hosts: LibvirtHostsPort,
    private readonly config: ConfigService,
    @Inject(SECURITY_AUDIT_CONTRIBUTIONS)
    contributions: SecurityAuditContribution[],
  ) {
    contributions.push(this);
  }

  checks() {
    const sshHosts = this.hosts.listShown().flatMap(({ ssh, state }) =>
      ssh
        ? [
            {
              username: ssh.username,
              pinned: ssh.pinnedFingerprint !== null,
              keyChanged: state.state === 'host-key-changed',
              keyUnavailable:
                'reason' in state && state.reason?.code === 'key_unavailable',
            },
          ]
        : [],
    );
    return virtualMachinesSecurityChecks({
      sshHosts,
      console: this.config.getOrThrow<VirtualMachinesSecurityInput['console']>(
        'app.virtualMachines.console',
      ),
    });
  }
}
