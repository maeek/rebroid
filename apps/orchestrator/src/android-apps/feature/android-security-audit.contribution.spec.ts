import { describe, it, expect } from 'vitest';
import {
  androidSecurityChecks,
  type AndroidSecurityInput,
} from './android-security-audit.contribution';

const hardened: AndroidSecurityInput = {
  containerProfile: 'hardened',
  securityOptions: [],
  cgroupnsMode: 'private',
  devices: ['/dev/ashmem:/dev/ashmem:rwm'],
  rendering: { mode: 'software', renderDevice: null },
};

const statusOf = (input: AndroidSecurityInput, id: string) =>
  androidSecurityChecks(input).find((check) => check.id === id);

describe('androidSecurityChecks', () => {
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

  it('flags the host cgroup namespace', () => {
    expect(
      statusOf({ ...hardened, cgroupnsMode: 'host' }, 'cgroup_namespace')
        ?.status,
    ).toBe('attention');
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
