import { describe, it, expect } from 'vitest';
import type { SecurityAuditCheckId } from './contracts/security-audit-check';
import {
  engineAndHostChecks,
  type SecurityAuditInput,
} from './security-audit-checks';
import {
  cpuInfoHasHypervisorFlag,
  parseSysctlInteger,
} from './host-kernel-probe';

const healthy: SecurityAuditInput = {
  engine: {
    securityOptions: [
      'name=apparmor',
      'name=seccomp,profile=builtin',
      'name=userns',
      'name=cgroupns',
    ],
    cgroupVersion: '2',
    kernelVersion: '6.8.0-45-generic',
  },
  host: { sameKernel: true, unprivilegedBpfDisabled: 2, hypervisor: true },
};

const statusOf = (input: SecurityAuditInput, id: SecurityAuditCheckId) =>
  engineAndHostChecks(input).find((check) => check.id === id);

describe('engineAndHostChecks', () => {
  it('never reports every check as in place, because kernel updates need review', () => {
    expect(
      engineAndHostChecks(healthy).filter(
        (check) => check.status !== 'in_place',
      ),
    ).toEqual([
      { id: 'kernel_updates', status: 'review', observed: '6.8.0-45-generic' },
    ]);
  });

  it('flags cgroup v1', () => {
    expect(
      statusOf(
        { ...healthy, engine: { ...healthy.engine!, cgroupVersion: '1' } },
        'cgroup_version',
      )?.status,
    ).toBe('attention');
  });

  it('flags an engine without seccomp or with an unconfined default profile', () => {
    const engine = healthy.engine!;
    expect(
      statusOf(
        { ...healthy, engine: { ...engine, securityOptions: [] } },
        'engine_seccomp',
      )?.status,
    ).toBe('attention');
    expect(
      statusOf(
        {
          ...healthy,
          engine: {
            ...engine,
            securityOptions: ['name=seccomp,profile=unconfined'],
          },
        },
        'engine_seccomp',
      )?.status,
    ).toBe('attention');
  });

  it('asks for review when user namespaces are not remapped', () => {
    expect(
      statusOf(
        {
          ...healthy,
          engine: {
            ...healthy.engine!,
            securityOptions: ['name=seccomp,profile=builtin'],
          },
        },
        'user_namespaces',
      )?.status,
    ).toBe('review');
  });

  it('reports engine checks as unknown when the engine is unreachable', () => {
    const input = { ...healthy, engine: null };
    for (const id of [
      'cgroup_version',
      'engine_seccomp',
      'user_namespaces',
    ] as const) {
      expect(statusOf(input, id)?.status).toBe('unknown');
    }
  });

  it('leaves the engine checks out when the deployment has no engine', () => {
    expect(
      engineAndHostChecks({ ...healthy, engine: undefined }).map(
        ({ id }) => id,
      ),
    ).toEqual(['unprivileged_bpf', 'host_virtualization', 'kernel_updates']);
  });

  it('does not trust kernel settings read from a different kernel', () => {
    const input = {
      ...healthy,
      host: { ...healthy.host, sameKernel: false },
    };
    expect(statusOf(input, 'unprivileged_bpf')?.status).toBe('unknown');
    expect(statusOf(input, 'host_virtualization')?.status).toBe('unknown');
  });

  it('flags unprivileged BPF and asks for review of a bare-metal host', () => {
    const input = {
      ...healthy,
      host: { sameKernel: true, unprivilegedBpfDisabled: 0, hypervisor: false },
    };
    expect(statusOf(input, 'unprivileged_bpf')).toEqual({
      id: 'unprivileged_bpf',
      status: 'attention',
      observed: '0',
    });
    expect(statusOf(input, 'host_virtualization')?.status).toBe('review');
  });
});

describe('host kernel parsing', () => {
  it('parses sysctl integers', () => {
    expect(parseSysctlInteger('2\n')).toBe(2);
    expect(parseSysctlInteger('')).toBeNull();
    expect(parseSysctlInteger(null)).toBeNull();
  });

  it('finds the hypervisor CPU flag', () => {
    expect(
      cpuInfoHasHypervisorFlag(
        'processor\t: 0\nflags\t\t: fpu vme hypervisor lahf_lm\n',
      ),
    ).toBe(true);
    expect(
      cpuInfoHasHypervisorFlag('processor\t: 0\nflags\t\t: fpu vme lahf_lm\n'),
    ).toBe(false);
    expect(cpuInfoHasHypervisorFlag('processor\t: 0\n')).toBeNull();
  });
});
