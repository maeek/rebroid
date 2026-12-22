import {
  runSecurityAuditChecks,
  type SecurityAuditCheckId,
  type SecurityAuditInput,
} from './security-audit-checks';
import {
  cpuInfoHasHypervisorFlag,
  parseSysctlInteger,
} from './host-kernel-probe';

const hardened: SecurityAuditInput = {
  containerProfile: 'hardened',
  securityOptions: [],
  cgroupnsMode: 'private',
  devices: ['/dev/ashmem:/dev/ashmem:rwm'],
  rendering: { mode: 'software', renderDevice: null },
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
  runSecurityAuditChecks(input).find((check) => check.id === id);

describe('runSecurityAuditChecks', () => {
  it('never reports every check as in place, because kernel updates need review', () => {
    const checks = runSecurityAuditChecks(hardened);
    expect(checks.filter((check) => check.status !== 'in_place')).toEqual([
      { id: 'kernel_updates', status: 'review', observed: '6.8.0-45-generic' },
    ]);
  });

  it('lists checks that need attention first', () => {
    const checks = runSecurityAuditChecks({
      ...hardened,
      containerProfile: 'privileged',
    });
    expect(checks[0]).toEqual({
      id: 'container_profile',
      status: 'attention',
      observed: 'privileged',
    });
  });

  it('asks for review of the restricted profile and accepts the hardened one', () => {
    expect(
      statusOf(
        { ...hardened, containerProfile: 'restricted' },
        'container_profile',
      ),
    ).toEqual({
      id: 'container_profile',
      status: 'review',
      observed: 'restricted',
    });
    expect(statusOf(hardened, 'container_profile')?.status).toBe('in_place');
  });

  it('flags options that undo seccomp or masked kernel paths', () => {
    expect(
      statusOf(
        {
          ...hardened,
          securityOptions: ['label=disable', 'seccomp:unconfined'],
        },
        'container_security_options',
      ),
    ).toEqual({
      id: 'container_security_options',
      status: 'attention',
      observed: 'seccomp:unconfined',
    });
  });

  it.each([
    [['/dev/mem:/dev/mem'], 'attention', '/dev/mem'],
    [['/dev/nvme0n1'], 'attention', '/dev/nvme0n1'],
    [['/dev/dri/card0:/dev/dri/card0:rwm'], 'attention', '/dev/dri/card0'],
    [['/dev/ttyUSB0'], 'review', '/dev/ttyUSB0'],
    [
      ['/dev/dri/renderD128:/dev/dri/renderD128:rwm'],
      'in_place',
      '/dev/dri/renderD128',
    ],
  ])('classifies device mappings %j', (devices, status, observed) => {
    expect(statusOf({ ...hardened, devices }, 'device_mappings')).toEqual({
      id: 'device_mappings',
      status,
      observed,
    });
  });

  it('flags the host cgroup namespace and cgroup v1', () => {
    expect(
      statusOf({ ...hardened, cgroupnsMode: 'host' }, 'cgroup_namespace')
        ?.status,
    ).toBe('attention');
    expect(
      statusOf(
        { ...hardened, engine: { ...hardened.engine!, cgroupVersion: '1' } },
        'cgroup_version',
      )?.status,
    ).toBe('attention');
  });

  it('flags an engine without seccomp or with an unconfined default profile', () => {
    const engine = hardened.engine!;
    expect(
      statusOf(
        { ...hardened, engine: { ...engine, securityOptions: [] } },
        'engine_seccomp',
      )?.status,
    ).toBe('attention');
    expect(
      statusOf(
        {
          ...hardened,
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
          ...hardened,
          engine: {
            ...hardened.engine!,
            securityOptions: ['name=seccomp,profile=builtin'],
          },
        },
        'user_namespaces',
      )?.status,
    ).toBe('review');
  });

  it('reports engine checks as unknown when the engine is unreachable', () => {
    const input = { ...hardened, engine: null };
    for (const id of [
      'cgroup_version',
      'engine_seccomp',
      'user_namespaces',
    ] as const) {
      expect(statusOf(input, id)?.status).toBe('unknown');
    }
  });

  it('does not trust kernel settings read from a different kernel', () => {
    const input = {
      ...hardened,
      host: { ...hardened.host, sameKernel: false },
    };
    expect(statusOf(input, 'unprivileged_bpf')?.status).toBe('unknown');
    expect(statusOf(input, 'host_virtualization')?.status).toBe('unknown');
  });

  it('flags unprivileged BPF and asks for review of a bare-metal host', () => {
    const input = {
      ...hardened,
      host: { sameKernel: true, unprivilegedBpfDisabled: 0, hypervisor: false },
    };
    expect(statusOf(input, 'unprivileged_bpf')).toEqual({
      id: 'unprivileged_bpf',
      status: 'attention',
      observed: '0',
    });
    expect(statusOf(input, 'host_virtualization')?.status).toBe('review');
  });

  it('asks for review of host GPU rendering', () => {
    expect(
      statusOf(
        {
          ...hardened,
          rendering: { mode: 'host', renderDevice: '/dev/dri/renderD128' },
        },
        'host_gpu',
      ),
    ).toEqual({
      id: 'host_gpu',
      status: 'review',
      observed: '/dev/dri/renderD128',
    });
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

  describe('virtual machine checks', () => {
    const vmChecks = (input: SecurityAuditInput) =>
      runSecurityAuditChecks(input).filter((check) =>
        check.id.startsWith('vm_'),
      );
    const host = {
      username: 'rebroid',
      pinned: true,
      keyChanged: false,
      keyUnavailable: false,
    };
    const console = {
      maxPerMachine: 4,
      maxPerUser: 4,
      maxSessions: 64,
      idleMinutes: 60,
      maxHours: 8,
    };

    it('leaves them out while the feature is off', () => {
      expect(vmChecks(hardened)).toEqual([]);
      expect(vmChecks({ ...hardened, virtualMachines: null })).toEqual([]);
    });

    it('checks only the console limits without SSH hosts', () => {
      const checks = vmChecks({
        ...hardened,
        virtualMachines: { sshHosts: [], console },
      });
      expect(checks.map((check) => check.id)).toEqual(['vm_console_limits']);
      expect(checks[0]?.status).toBe('in_place');
    });

    it('rates host key pinning by the worst host', () => {
      const status = (hosts: (typeof host)[]) =>
        statusOf(
          { ...hardened, virtualMachines: { sshHosts: hosts, console } },
          'vm_host_key_pinning',
        );
      expect(status([host])).toEqual({
        id: 'vm_host_key_pinning',
        status: 'in_place',
        observed: '1/1',
      });
      expect(status([host, { ...host, pinned: false }])?.status).toBe('review');
      expect(
        status([host, { ...host, pinned: false, keyChanged: true }])?.status,
      ).toBe('attention');
    });

    it('flags a host key the keyring cannot open', () => {
      const input = (keyUnavailable: boolean) => ({
        ...hardened,
        virtualMachines: {
          sshHosts: [{ ...host, keyUnavailable }],
          console,
        },
      });
      expect(statusOf(input(false), 'vm_host_key_storage')?.status).toBe(
        'in_place',
      );
      expect(statusOf(input(true), 'vm_host_key_storage')?.status).toBe(
        'attention',
      );
    });

    it('always asks for review of the SSH key restrictions and lists the users', () => {
      expect(
        statusOf(
          {
            ...hardened,
            virtualMachines: {
              sshHosts: [host, { ...host, username: 'root' }],
              console,
            },
          },
          'vm_ssh_access',
        ),
      ).toEqual({
        id: 'vm_ssh_access',
        status: 'review',
        observed: 'rebroid, root',
      });
    });

    it('asks for review of more consoles than the ceilings', () => {
      expect(
        statusOf(
          {
            ...hardened,
            virtualMachines: {
              sshHosts: [],
              console: { ...console, maxPerUser: 32 },
            },
          },
          'vm_console_limits',
        )?.status,
      ).toBe('review');
    });

    it('does not rate the time limits, and says when there are none', () => {
      expect(
        statusOf(
          {
            ...hardened,
            virtualMachines: {
              sshHosts: [],
              console: { ...console, idleMinutes: null, maxHours: null },
            },
          },
          'vm_console_limits',
        ),
      ).toEqual({
        id: 'vm_console_limits',
        status: 'in_place',
        observed: 'no idle limit, no time limit, 4 per user',
      });
    });
  });
});
