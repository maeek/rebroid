import { describe, it, expect, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import type { FeatureFlagKey } from '../feature-flags/feature-flag.registry';
import {
  check,
  type SecurityAuditCheck,
} from './contracts/security-audit-check';
import { SecurityAuditService } from './security-audit.service';

const createAudit = ({
  installed = true,
  enabled = [] as FeatureFlagKey[],
  engineSummary = vi.fn().mockResolvedValue({
    securityOptions: ['name=seccomp,profile=builtin'],
    cgroupVersion: '2',
    kernelVersion: '6.8.0',
  }),
} = {}) => {
  const contribution = (
    feature: FeatureFlagKey,
    checks: SecurityAuditCheck[],
  ) => ({ feature, checks: vi.fn().mockResolvedValue(checks) });
  // Registered in the opposite order of the report.
  const machines = contribution('feature.virtual-machines', [
    check('vm_ssh_access', 'review', 'root'),
    check('vm_host_key_pinning', 'attention', '1/1'),
  ]);
  const android = contribution('feature.android', [
    check('host_gpu', 'review'),
    check('container_profile', 'attention', 'privileged'),
  ]);
  const service = new SecurityAuditService(
    { engineSummary } as never,
    {
      read: vi.fn().mockResolvedValue({
        kernelRelease: '6.8.0',
        unprivilegedBpfDisabled: 2,
        hypervisor: true,
      }),
    } as never,
    { isInstalled: () => installed } as never,
    {
      isEnabled: (key: FeatureFlagKey) => enabled.includes(key),
    } as never,
    [machines, android],
  );
  const ids = async () => (await service.run()).checks.map(({ id }) => id);
  return { service, ids, engineSummary, machines, android };
};

describe('SecurityAuditService', () => {
  it('lists every check most urgent first, whoever registered first', async () => {
    const { ids } = createAudit({
      enabled: ['feature.android', 'feature.virtual-machines'],
    });
    await expect(ids()).resolves.toEqual([
      'container_profile',
      'vm_host_key_pinning',
      'user_namespaces',
      'host_gpu',
      'kernel_updates',
      'vm_ssh_access',
      'cgroup_version',
      'engine_seccomp',
      'unprivileged_bpf',
      'host_virtualization',
    ]);
  });

  it('asks neither the engine nor a feature that is not in use', async () => {
    const { ids, engineSummary, machines, android } = createAudit({
      installed: false,
      enabled: ['feature.virtual-machines'],
    });
    await expect(ids()).resolves.toEqual([
      'vm_host_key_pinning',
      'kernel_updates',
      'vm_ssh_access',
      'unprivileged_bpf',
      'host_virtualization',
    ]);
    expect(engineSummary).not.toHaveBeenCalled();
    expect(android.checks).not.toHaveBeenCalled();
    expect(machines.checks).toHaveBeenCalledTimes(1);
  });

  it('reports the engine checks as unknown when the engine cannot be read', async () => {
    vi.spyOn(Logger.prototype, 'warn').mockReturnValue();
    const { service } = createAudit({
      engineSummary: vi.fn().mockRejectedValue(new Error('refused')),
    });
    expect((await service.run()).checks).toEqual([
      { id: 'kernel_updates', status: 'review', observed: null },
      { id: 'cgroup_version', status: 'unknown', observed: null },
      { id: 'engine_seccomp', status: 'unknown', observed: null },
      { id: 'user_namespaces', status: 'unknown', observed: null },
      { id: 'unprivileged_bpf', status: 'unknown', observed: null },
      { id: 'host_virtualization', status: 'unknown', observed: null },
    ]);
  });
});
