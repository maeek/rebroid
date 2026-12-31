import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type Dockerode from 'dockerode';
import { parse } from 'yaml';
import { containerInspect } from '../testing/fake-container-engine';
import {
  commandRefusalOf,
  factsOfInspect,
  factsOfListed,
  ownNameOf,
  protectionOf,
  rebroidContainerOf,
  type RebroidIdentity,
} from './protected-container';

const project = (name: string) => ({ 'com.docker.compose.project': name });

const orchestrator = containerInspect({
  name: 'rebroid-rebroid-1',
  image: 'example.test/own-build:1',
  labels: project('rebroid'),
  mounts: [
    {
      Type: 'bind',
      Source: '/run/user/1000/engine',
      Destination: '/var/run/docker.sock',
    },
    {
      Type: 'volume',
      Name: 'rebroid_orchestrator-keys',
      Source: '/volumes/rebroid_orchestrator-keys/_data',
      Destination: '/app/workflow-secrets',
    },
    { Type: 'bind', Source: '/srv/backups/', Destination: '/app/backups' },
  ],
});
const rebroid: RebroidIdentity = {
  container: rebroidContainerOf(orchestrator, 'a1b2c3d4e5f6'),
  displaySidecar: { name: 'rebroid-display-sidecar' },
};
const outside: RebroidIdentity = { ...rebroid, container: null };

const protection = (
  inspect: Dockerode.ContainerInspectInfo,
  others: Dockerode.ContainerInspectInfo[] = [],
  identity = rebroid,
) =>
  protectionOf(factsOfInspect(inspect), identity, async (reference) => {
    const found = others.find(
      ({ Id, Name }) => Id === reference || Name === `/${reference}`,
    );
    return found ? factsOfInspect(found) : null;
  });

describe('containers that belong to Rebroid', () => {
  it('leaves the containers of others alone', async () => {
    await expect(protection(containerInspect())).resolves.toBeNull();
    await expect(
      protection(containerInspect({ labels: project('shop') })),
    ).resolves.toBeNull();
    await expect(
      protection(containerInspect(), [], outside),
    ).resolves.toBeNull();
  });

  it.each([
    ['its own container', orchestrator, 'orchestrator'],
    [
      'a container with its hostname',
      containerInspect({ hostname: 'a1b2c3d4e5f6' }),
      'orchestrator',
    ],
    [
      'a managed device',
      containerInspect({ labels: { 'com.rebroid.managed': 'true' } }),
      'label',
    ],
    [
      'a helper with only a label of its own',
      containerInspect({
        labels: { 'com.rebroid.egress-adapter.version': '3' },
      }),
      'label',
    ],
    [
      'a service of its Compose project',
      containerInspect({ labels: project('rebroid') }),
      'compose-project',
    ],
    [
      'one of its images',
      containerInspect({ image: 'ghcr.io/maeek/rebroid/host-agent:latest' }),
      'service-image',
    ],
    [
      'the display sidecar by its name',
      containerInspect({ name: 'rebroid-display-sidecar' }),
      'display-sidecar',
    ],
  ])('protects %s', async (_case, inspect, reason) => {
    await expect(protection(inspect)).resolves.toBe(reason);
  });

  it('protects every service of the shipped Compose file by its image alone', async () => {
    const { services } = parse(
      readFileSync(
        join(__dirname, '../../../../../deploy/compose.yaml'),
        'utf8',
      ),
      { merge: true },
    ) as { services: Record<string, { image: string }> };
    expect(Object.keys(services).length).toBeGreaterThan(4);
    for (const [name, { image }] of Object.entries(services))
      expect([
        name,
        await protection(containerInspect({ name, image }), [], outside),
      ]).toEqual([name, 'service-image']);
  });

  it.each(['NetworkMode', 'PidMode', 'IpcMode'])(
    'protects a container that joined one of its containers through %s',
    async (mode) => {
      const joined = (name: string, other: string) =>
        containerInspect({ name, host: { [mode]: `container:${other}` } });
      const plain = containerInspect();

      await expect(
        protection(joined('one', orchestrator.Id), [orchestrator]),
      ).resolves.toBe('joined');
      await expect(
        protection(joined('two', 'one'), [
          joined('one', orchestrator.Id),
          orchestrator,
        ]),
      ).resolves.toBe('joined');
      await expect(
        protection(joined('one', plain.Id), [plain]),
      ).resolves.toBeNull();
      await expect(protection(joined('one', 'gone'))).resolves.toBe('joined');
    },
  );

  it('protects what it cannot follow to the end', async () => {
    const chain = ['a', 'b', 'c', 'd', 'e'].map((name, index, all) =>
      containerInspect({
        name,
        host: all[index + 1]
          ? { NetworkMode: `container:${all[index + 1]}` }
          : {},
      }),
    );
    await expect(protection(chain[0], chain)).resolves.toBe('joined');
    await expect(protection(chain[1], chain)).resolves.toBeNull();
  });

  it('reads the list with the same rules, and never an alias as the name', async () => {
    const row = {
      Id: 'f'.repeat(64),
      Names: ['/web/db', '/db'],
      Image: 'postgres:17',
      Labels: project('rebroid'),
      HostConfig: { NetworkMode: 'container:x' },
    } as unknown as Dockerode.ContainerInfo;
    expect(factsOfListed(row)).toMatchObject({
      name: 'db',
      namespaceModes: ['container:x'],
    });
    expect(ownNameOf(['/web/db'])).toBeNull();
    await expect(
      protectionOf(factsOfListed(row), rebroid, async () => null),
    ).resolves.toBe('compose-project');
  });
});

describe('commands in containers', () => {
  const refusal = (fields: Parameters<typeof containerInspect>[0]) =>
    commandRefusalOf(
      containerInspect(fields),
      rebroid,
      '/run/engine/custom.sock',
    );
  const bind = (Source: string, RW = true) => ({
    mounts: [{ Type: 'bind' as const, Source, Destination: '/data', RW }],
  });

  it('allows them in an ordinary container with its own mounts', () => {
    expect(
      refusal({
        host: {
          NetworkMode: 'bridge',
          PidMode: 'private',
          CapAdd: ['NET_ADMIN', 'CAP_CHOWN'],
          Devices: [
            '/dev/ttyUSB0',
            '/dev/serial/by-id/usb-Zigbee',
            '/dev/dri',
            '/dev/dri/renderD128',
            '/dev/net/tun',
          ].map((PathOnHost) => ({ PathOnHost })),
          DeviceCgroupRules: ['c 188:* rwm'],
        },
        mounts: [
          { Type: 'volume', Name: 'pgdata', Source: '/volumes/pgdata/_data' },
          { Type: 'bind', Source: '/etc/localtime' },
          { Type: 'bind', Source: '/srv/backups-of-shop' },
          { Type: 'tmpfs', Source: '' },
        ],
      }),
    ).toBeNull();
    expect(
      refusal({ host: { NetworkMode: 'host', CapAdd: ['CHOWN'] } }),
    ).toBeNull();
  });

  it.each([
    [
      "changes to the host's network",
      { host: { NetworkMode: 'host', CapAdd: ['CAP_NET_ADMIN'] } },
      'capability',
    ],
    ['a privileged container', { host: { Privileged: true } }, 'privileged'],
    ['the host processes', { host: { PidMode: 'host' } }, 'process-namespace'],
    [
      'the processes of another container',
      { host: { PidMode: 'container:x' } },
      'process-namespace',
    ],
    ['the host IPC', { host: { IpcMode: 'host' } }, 'ipc-namespace'],
    ...[
      'ALL',
      'SYS_ADMIN',
      'CAP_SYS_ADMIN',
      'cap_sys_ptrace',
      'SYS_MODULE',
      'SYS_RAWIO',
      'DAC_READ_SEARCH',
      'BPF',
    ].map((capability) => [
      `the capability ${capability}`,
      { host: { CapAdd: [capability] } },
      'capability',
    ]),
    ...[
      '/dev/sda',
      '/dev/nvme0n1p1',
      '/dev/mapper/data',
      '/dev/disk/by-id/ata-1',
      '/dev/sg0',
      '/dev/mem',
      '/dev/backup',
      '/dev',
      '/dev/dri/../sda',
    ].map((PathOnHost) => [
      `the host device ${PathOnHost}`,
      { host: { Devices: [{ PathOnHost }] } },
      'device',
    ]),
    ...['b 8:* rwm', 'a *:* rwm', 'c *:* rwm', 'c 1:1 r', 'c 21:0 rwm'].map(
      (rule) => [
        `the device rule ${rule}`,
        { host: { DeviceCgroupRules: [rule] } },
        'device',
      ],
    ),
    ...[
      '/var/run/docker.sock',
      '/run/user/1000/podman/podman.sock',
      '/x/containerd.sock',
      '/x/crio.sock',
      '/run/engine/custom.sock',
      '/run/engine/',
    ].map((path) => [`the engine socket ${path}`, bind(path), 'engine-socket']),
    ...[
      '/proc',
      '/sys',
      '/dev',
      '/etc/',
      '/root',
      '/boot',
      '/usr',
      '/var',
      '/var/lib',
      '/var/lib/docker',
      '/var/lib/containers',
      '/var/lib/containerd',
      '/srv/../etc',
      '/root/.ssh',
      '/root/app',
      '/var/roothome/app',
      '/etc/cron.d',
      '/etc/ssl',
      '/etc/ssl/private',
      '/etc/localtime.d',
      '/proc/1/root',
      '/sys/fs/cgroup',
      '/dev/sda',
      '/dev/shm',
      '/run/systemd',
      '/run/libvirt',
      '/var/run/libvirt/libvirt-sock',
      '/run/user/1000/podman',
      '/run/containers/storage',
      '/usr/local/bin',
      '/usr/share',
      '/bin',
      '/sbin',
      '/lib/systemd/system',
      '/lib64',
      '/var/spool',
      '/var/spool/cron/crontabs',
      '/var/lib/docker/volumes/x/_data',
      '/var/lib/containers/storage',
      '/var/lib/kubelet/pods',
      '/var/lib/libvirt/images',
      '/home',
      '/home/me/',
      '/var/home/me',
      '/home/me/.ssh/id_ed25519',
      '/srv/keys/.gnupg',
      '/home/me/.local/share/containers/storage',
      '/home/me/.local/share/docker/volumes',
      '/srv/sockets/libvirt-sock',
      '/srv/sockets/libvirt-sock-ro',
      '/srv/sockets/libvirt-admin-sock',
      '/srv/sockets/virtqemud-sock',
    ].map((path) => [`the host folder ${path}`, bind(path), 'host-path']),
    [
      'a volume of Rebroid',
      { mounts: [{ Type: 'volume', Name: 'rebroid_orchestrator-keys' }] },
      'rebroid-data',
    ],
    ...['/srv/backups', '/srv/backups/db', '/srv', '/volumes'].map((path) => [
      `Rebroid's folder through ${path}`,
      bind(path),
      'rebroid-data',
    ]),
  ] as [string, Parameters<typeof containerInspect>[0], string][])(
    'refuses them with %s',
    (_case, fields, reason) => {
      expect(refusal(fields)).toBe(reason);
    },
  );

  it.each([
    '/home/me/docker/app',
    '/home/me/.config/app',
    '/var/home/me/app',
    '/srv/x',
    '/srv/etc',
    '/opt/x',
    '/mnt/x',
    '/var/lib/myapp',
    '/var/lib/docker-data',
    '/var/log/shop',
    '/library',
    '/srv/x/.sshd',
    '/etc/localtime',
    '/etc/timezone',
    '/dev/null',
    '/dev/dri',
    '/dev/ttyUSB0',
  ])('allows them with %s mounted writable', (path) => {
    expect(refusal(bind(path))).toBeNull();
  });

  it.each([
    '/etc/hostname',
    '/etc/hosts',
    '/etc/resolv.conf',
    '/etc/ssl/certs',
    '/etc/ssl/certs/ca-certificates.crt',
    '/etc/ca-certificates',
    '/usr/share/ca-certificates',
    '/usr/share/zoneinfo/Europe/Warsaw',
    '/run/udev',
    '/var/run/udev',
  ])('allows them with %s only when it is mounted read-only', (path) => {
    expect(refusal(bind(path, false))).toBeNull();
    expect(refusal(bind(path))).toBe('host-path');
  });

  it('refuses them with a system folder that is mounted read-only', () => {
    expect(refusal(bind('/etc/ssl/private', false))).toBe('host-path');
    expect(refusal(bind('/root/.ssh', false))).toBe('host-path');
  });

  it('allows them with a named volume in the storage of the engine', () => {
    expect(
      refusal({
        mounts: [
          {
            Type: 'volume',
            Name: 'pgdata',
            Source: '/var/lib/containers/storage/volumes/pgdata/_data',
            RW: true,
          },
        ],
      }),
    ).toBeNull();
  });

  it('finds the engine socket through /run and /var/run alike', () => {
    expect(refusal(bind('/var/run/engine/custom.sock'))).toBe('engine-socket');
  });

  it.each(['/', '/run', '/var/run'])('refuses them with %s', (path) => {
    expect(refusal(bind(path))).not.toBeNull();
    expect(commandRefusalOf(containerInspect(bind(path)), outside, null)).toBe(
      'host-path',
    );
  });
});
