import { createHash } from 'node:crypto';
import {
  binderMajorOf,
  HardenedProfileUnavailableError,
  redroidContainerProfileHostConfig,
} from './docker-container-profile';
import { hardenedSeccompProfile } from './hardened-seccomp-profile';

const procDevices = `Character devices:
  1 mem
 10 misc
226 drm
234 binder
511 dma_heap

Block devices:
  7 loop
259 binder
`;

describe('binderMajorOf', () => {
  it('reads the binder character device major, not a block device of the same name', () => {
    expect(binderMajorOf(procDevices)).toBe(234);
  });

  it('returns null when binder is not registered', () => {
    expect(binderMajorOf('Character devices:\n  1 mem\n')).toBeNull();
  });
});

describe('hardened container profile', () => {
  it('needs the host binder major', () => {
    expect(() =>
      redroidContainerProfileHostConfig('hardened', { binderMajor: null }),
    ).toThrow(HardenedProfileUnavailableError);
  });

  it('allows only binder devices, binds /sys without submounts and filters open_by_handle_at', () => {
    const profile = redroidContainerProfileHostConfig('hardened', {
      binderMajor: 234,
    });
    expect(profile.hostConfig.Privileged).toBe(false);
    expect(profile.hostConfig.CapDrop).toEqual(['ALL']);
    expect(profile.hostConfig.CapAdd).toContain('DAC_READ_SEARCH');
    expect(profile.hostConfig.DeviceCgroupRules).toEqual(['c 234:* rwm']);
    expect(profile.hostConfig.Binds).toBeUndefined();
    expect(profile.hostConfig.Mounts).toEqual([
      {
        Type: 'bind',
        Source: '/sys',
        Target: '/sys',
        ReadOnly: false,
        BindOptions: { NonRecursive: true },
      },
    ]);
    const seccomp = profile.securityOptions.find((option) =>
      option.startsWith('seccomp='),
    );
    expect(JSON.parse(seccomp!.slice('seccomp='.length))).toEqual(
      hardenedSeccompProfile,
    );
    expect(profile.securityOptions).toEqual(
      expect.arrayContaining(['apparmor=unconfined', 'label=disable']),
    );
  });

  it('leaves the restricted profile unchanged', () => {
    const profile = redroidContainerProfileHostConfig('restricted');
    expect(profile.hostConfig.Binds).toEqual(['/sys:/sys:rw']);
    expect(profile.hostConfig.DeviceCgroupRules).toEqual(['c *:* rwm']);
    expect(profile.securityOptions).toEqual([
      'apparmor=unconfined',
      'label=disable',
    ]);
  });
});

describe('hardened seccomp profile', () => {
  const removedRule = {
    names: ['open_by_handle_at'],
    action: 'SCMP_ACT_ALLOW',
    includes: { caps: ['CAP_DAC_READ_SEARCH'] },
  };

  it('never allows open_by_handle_at', () => {
    expect(
      hardenedSeccompProfile.syscalls.some((rule) =>
        (rule.names as readonly string[]).includes('open_by_handle_at'),
      ),
    ).toBe(false);
    expect(hardenedSeccompProfile.defaultAction).toBe('SCMP_ACT_ERRNO');
  });

  it('is the pinned moby default profile with only that rule removed', () => {
    const syscalls = [...hardenedSeccompProfile.syscalls] as unknown[];
    // The rule sat between the CAP_DAC_READ_SEARCH-free rules and the CAP_SYS_ADMIN block, at index 45.
    syscalls.splice(45, 0, removedRule);
    const original = JSON.stringify({ ...hardenedSeccompProfile, syscalls });
    expect(createHash('sha256').update(original).digest('hex')).toBe(
      '840fa11a410d9815df611cd20d3ab39b5c24025f358fac11e8a19687ed4e9803',
    );
  });
});
