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

  it('leaves the engine checks out when the deployment has no engine', () => {
    expect(
      engineAndHostChecks({ ...healthy, engine: undefined }).map(
        ({ id }) => id,
      ),
    ).toEqual(['unprivileged_bpf', 'host_virtualization', 'kernel_updates']);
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
