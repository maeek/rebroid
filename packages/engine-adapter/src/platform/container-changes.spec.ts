import { describe, it, expect } from 'vitest';
import type { ContainerChanges } from '@rebroid/core/contracts/docker';
import type Dockerode from 'dockerode';
import { fakeId } from '../testing';
import {
  changeableSettingsOf,
  hasChanges,
  withChanges,
} from './container-changes';
import type { ImageDefaults } from './container-replacement';

const megabyte = 1024 * 1024;
const image = {
  Env: ['PATH=/bin', 'VERSION=1'],
  Volumes: { '/data/': {} },
} as ImageDefaults;

const changed = (
  create: Dockerode.ContainerCreateOptions,
  changes: ContainerChanges,
) => withChanges(create, changes, { image, cpus: 4 });
const hostOf = (host: object, changes: ContainerChanges) =>
  changed({ HostConfig: host }, changes).HostConfig;
const settingsOf = (create: Dockerode.ContainerCreateOptions) =>
  changeableSettingsOf(create, image);

it('counts even an empty list as a change', () => {
  expect(hasChanges({})).toBe(false);
  expect(hasChanges({ env: undefined })).toBe(false);
  expect(hasChanges({ ports: [] })).toBe(true);
});

describe('the environment', () => {
  const own = { Env: ['VERSION=2', 'TZ=UTC', 'EMPTY'] };
  const env = (set: Record<string, string>, remove: string[] = []) => ({
    env: { set, remove },
  });

  it('is shown with what the image brings', () => {
    expect(settingsOf({ Env: ['VERSION=2', 'A=b=c'] }).env).toEqual([
      { name: 'PATH', value: '/bin', imageValue: '/bin' },
      { name: 'VERSION', value: '2', imageValue: '1' },
      { name: 'A', value: 'b=c', imageValue: null },
    ]);
  });

  it('keeps every variable that is not named', () => {
    expect(changed(own, env({ TZ: 'Europe/Warsaw', NEW: '' })).Env).toEqual([
      'VERSION=2',
      'EMPTY',
      'TZ=Europe/Warsaw',
      'NEW=',
    ]);
  });

  it('goes back to the value of the image, and removes an own one', () => {
    expect(changed(own, env({}, ['VERSION', 'TZ', 'GONE'])).Env).toEqual([
      'EMPTY',
    ]);
  });

  it('cannot lose what only the image sets', () => {
    expect(() => changed(own, env({ TZ: 'secret' }, ['PATH']))).toThrow(
      'The image sets PATH, so it can be changed but not removed.',
    );
  });

  it('takes names that objects have of their own', () => {
    expect(
      changed({ Env: ['constructor=1'] }, env({ toString: 'x' })).Env,
    ).toEqual(['constructor=1', 'toString=x']);
  });
});

describe('the ports', () => {
  const web = {
    containerPort: 80,
    protocol: 'tcp' as const,
    hostIp: null,
    hostPort: 8080,
  };
  const HostConfig = {
    PortBindings: {
      '80/tcp': [
        { HostIp: '', HostPort: '8080' },
        { HostIp: '127.0.0.1', HostPort: '' },
      ],
      '90/tcp': [{ HostIp: '', HostPort: '9000-9010' }],
      '53/udp': null,
    },
  };

  it('are shown one by one, and ranges as they are written', () => {
    expect(settingsOf({ HostConfig })).toMatchObject({
      ports: [web, { ...web, hostIp: '127.0.0.1', hostPort: null }],
      keptPorts: ['9000-9010:90/tcp'],
      portsRefusal: null,
    });
  });

  it('are all replaced but the ranges, and exposed', () => {
    expect(
      changed(
        {
          ExposedPorts: { '80/tcp': {}, '90/tcp': {}, '70/tcp': {} },
          HostConfig,
        },
        { ports: [{ ...web, containerPort: 443, hostIp: '::1' }] },
      ),
    ).toEqual({
      ExposedPorts: { '70/tcp': {}, '90/tcp': {}, '443/tcp': {} },
      HostConfig: {
        PortBindings: {
          '90/tcp': [{ HostIp: '', HostPort: '9000-9010' }],
          '443/tcp': [{ HostIp: '::1', HostPort: '8080' }],
        },
      },
    });
  });

  it('can be the same port on two addresses, and not twice on one', () => {
    const here = { ...web, hostIp: '127.0.0.1' };
    const there = { ...web, hostIp: '192.168.1.2', containerPort: 81 };
    expect(hostOf({}, { ports: [here, there] })?.PortBindings).toEqual({
      '80/tcp': [{ HostIp: '127.0.0.1', HostPort: '8080' }],
      '81/tcp': [{ HostIp: '192.168.1.2', HostPort: '8080' }],
    });
    expect(() => changed({}, { ports: [web, there] })).toThrow(
      'Two ports use port 8080 of the host.',
    );
  });

  it.each(['host', 'none', 'container:vpn'])(
    'are refused with the network mode %s',
    (NetworkMode) => {
      expect(() => hostOf({ NetworkMode }, { ports: [web] })).toThrow(/ports/i);
      expect(
        settingsOf({ HostConfig: { NetworkMode } }).portsRefusal,
      ).not.toBeNull();
    },
  );
});

describe('the mounts', () => {
  const unnamed = fakeId('volume');
  const volume = (source: string | null, target: string, readOnly = false) => ({
    type: 'volume' as const,
    source,
    target,
    readOnly,
  });
  const HostConfig = {
    Binds: ['data:/data', '/srv/www/:/www/:ro,z', `${unnamed}:/cache:rw`],
    Mounts: [
      {
        Type: 'bind',
        Source: '/etc/hosts',
        Target: '/hosts',
        ReadOnly: true,
        BindOptions: { Propagation: 'rslave' },
      },
      { Type: 'npipe', Source: 'pipe', Target: '/pipe' },
    ],
    Tmpfs: { '/tmp': 'size=1m' },
  } as unknown as Dockerode.HostConfig;
  const { mounts, keptMounts } = settingsOf({ HostConfig });

  it('are shown the same however they were asked for', () => {
    expect(mounts).toEqual([
      volume('data', '/data'),
      { type: 'bind', source: '/srv/www', target: '/www', readOnly: true },
      volume(null, '/cache'),
      { type: 'bind', source: '/etc/hosts', target: '/hosts', readOnly: true },
      { type: 'tmpfs', source: null, target: '/tmp', readOnly: false },
    ]);
    expect(keptMounts).toEqual(['/pipe']);
  });

  it('stay exactly as they were when they are sent back', () => {
    expect(hostOf(HostConfig, { mounts })).toEqual(HostConfig);
  });

  it('keep their options when one part of them changes', () => {
    const next = mounts.map((mount) => ({
      ...mount,
      readOnly: !mount.readOnly,
      ...(mount.target === '/www' && { source: '/srv/other' }),
    }));
    expect(hostOf(HostConfig, { mounts: next })).toEqual({
      Binds: ['data:/data:ro', '/srv/other:/www/:rw,z', `${unnamed}:/cache:ro`],
      Mounts: [
        {
          Type: 'bind',
          Source: '/etc/hosts',
          Target: '/hosts',
          ReadOnly: false,
          BindOptions: { Propagation: 'rslave' },
        },
        { Type: 'npipe', Source: 'pipe', Target: '/pipe' },
      ],
      Tmpfs: { '/tmp': 'ro,size=1m' },
    });
  });

  it('ask for a new folder so that the engine refuses a missing one', () => {
    expect(
      hostOf(
        {},
        {
          mounts: [
            { type: 'bind', source: '/srv/', target: '/a/', readOnly: true },
            volume('b', '/b'),
          ],
        },
      ),
    ).toEqual({
      Binds: [],
      Mounts: [
        { Type: 'bind', Source: '/srv', Target: '/a', ReadOnly: true },
        { Type: 'volume', Source: 'b', Target: '/b' },
      ],
      Tmpfs: {},
    });
  });

  it('give a removed path no empty volume in its place', () => {
    expect(
      changed(
        {
          Volumes: { '/cache/': {}, '/other': {} },
          HostConfig: { Binds: ['data:/data', `${unnamed}:/cache:rw`] },
        },
        { mounts: [volume('data', '/data')] },
      ),
    ).toMatchObject({
      Volumes: { '/other': {} },
      HostConfig: { Binds: ['data:/data'] },
    });
  });

  it('cannot leave a path where the image wants a volume', () => {
    expect(() => hostOf(HostConfig, { mounts: mounts.slice(1) })).toThrow(
      'The image wants a volume at /data, so what is mounted there can be changed but not removed.',
    );
  });

  it('refuse two at one path, also at one that is not shown', () => {
    for (const target of ['/www/', '/pipe'])
      expect(() =>
        hostOf(HostConfig, { mounts: [...mounts, volume('x', target)] }),
      ).toThrow(`Two mounts use ${target.replace(/\/$/, '')}.`);
  });

  it('are refused when they come from another container', () => {
    const host = { VolumesFrom: ['db'] };
    expect(() => hostOf(host, { mounts: [] })).toThrow(/another one/);
    expect(settingsOf({ HostConfig: host }).mountsRefusal).not.toBeNull();
  });
});

describe('the limits', () => {
  const limits = (memoryBytes: number | null, nanoCpus: number | null) => ({
    limits: { memoryBytes, nanoCpus },
  });

  it('are shown for both ways to limit the CPU', () => {
    expect(
      settingsOf({ HostConfig: { Memory: megabyte, NanoCpus: 5e8 } }).limits,
    ).toEqual({ memoryBytes: megabyte, nanoCpus: 5e8 });
    expect(
      settingsOf({ HostConfig: { CpuQuota: 150_000, CpuPeriod: 0 } }).limits,
    ).toEqual({ memoryBytes: null, nanoCpus: 1.5e9 });
  });

  it('leave a CPU limit alone that is said another way', () => {
    const host = { CpuQuota: 150_000, Memory: 0 };
    expect(hostOf(host, limits(64 * megabyte, 1.5e9))).toMatchObject({
      CpuQuota: 150_000,
      Memory: 64 * megabyte,
    });
    expect(hostOf(host, limits(null, 2e9))).toMatchObject({
      CpuQuota: 0,
      CpuPeriod: 0,
      NanoCpus: 2e9,
    });
  });

  it.each([
    ['the engine chose it', 200, 400, 300, 0],
    ['somebody chose it', 200, 250, 300, 350],
    ['it is off', 200, 200, 300, 300],
    ['it has no end', 200, -1, 300, -1],
    ['the memory gets none', 200, 250, null, 0],
  ])(
    'keep the swap when %s',
    (_case, Memory, MemorySwap, memoryBytes, expected) => {
      expect(
        hostOf({ Memory, MemorySwap }, limits(memoryBytes, null))?.MemorySwap,
      ).toBe(expected);
    },
  );

  it('are refused where the engine or the host cannot give them', () => {
    expect(() => hostOf({}, limits(null, 5e9))).toThrow(
      'The host has only 4 CPUs.',
    );
    expect(() =>
      hostOf(
        { MemoryReservation: 128 * megabyte },
        limits(64 * megabyte, null),
      ),
    ).toThrow(/reserves 128 MB/);
  });
});

describe('the restart policy', () => {
  const policy = (name: 'no' | 'always' | 'on-failure') => ({
    restartPolicy: { name, maximumRetries: 3 },
  });

  it('counts retries only after a failure', () => {
    expect(hostOf({}, policy('on-failure'))?.RestartPolicy).toEqual({
      Name: 'on-failure',
      MaximumRetryCount: 3,
    });
    expect(hostOf({}, policy('always'))?.RestartPolicy).toEqual({
      Name: 'always',
      MaximumRetryCount: 0,
    });
  });

  it('is refused for a container that is removed when it stops', () => {
    expect(() => hostOf({ AutoRemove: true }, policy('always'))).toThrow(
      /removed when it stops/,
    );
    expect(hostOf({ AutoRemove: true }, policy('no'))).toBeDefined();
  });
});
