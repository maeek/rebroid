import { describe, it, expect } from 'vitest';
import type Dockerode from 'dockerode';
import { fakeContainer, fakeId } from '../testing';
import { replacementOf } from './container-replacement';

const image = {
  Env: ['PATH=/bin', 'VERSION=1'],
  Cmd: ['serve'],
  Entrypoint: ['/entry'],
  WorkingDir: '/app',
  User: 'app',
  Labels: { 'org.version': '1' },
  ExposedPorts: { '80/tcp': {} },
  Volumes: { '/data': {} },
};

interface Changes {
  config?: object;
  host?: object;
  mounts?: object[];
  networks?: object;
}

const replaced = (
  { config, host, mounts = [], networks = {} }: Changes = {},
  old: Parameters<typeof replacementOf>[1] = image,
) => {
  const container = fakeContainer({ name: 'web' });
  Object.assign(container.Config, structuredClone(image), config);
  Object.assign(container.HostConfig, host);
  Object.assign(container, {
    Mounts: mounts,
    NetworkSettings: { Networks: networks },
  });
  return replacementOf(container, old, 'sha256:new', 'web-new');
};

const configOf = (changes: Changes) =>
  replaced(changes).create as Dockerode.ContainerCreateOptions &
    Record<string, unknown>;

describe(replacementOf.name, () => {
  it('leaves what the old image brought to the new one', () => {
    const create = configOf({});
    expect(create).toMatchObject({
      name: 'web-new',
      Image: 'postgres:17',
      Env: [],
      Labels: {},
      ExposedPorts: {},
      Volumes: {},
    });
    for (const key of ['Cmd', 'Entrypoint', 'WorkingDir', 'User', 'Hostname'])
      expect(create).not.toHaveProperty(key);
  });

  it('keeps what somebody chose', () => {
    expect(
      configOf({
        config: {
          Env: ['PATH=/bin', 'VERSION=2', 'TZ=Europe/Warsaw'],
          Cmd: ['serve', '--all'],
          User: '1000',
          Hostname: 'shop',
          Labels: { 'org.version': '1', role: 'web' },
        },
        host: { RestartPolicy: { Name: 'always' }, Privileged: false },
      }),
    ).toMatchObject({
      Env: ['VERSION=2', 'TZ=Europe/Warsaw'],
      Cmd: ['serve', '--all'],
      User: '1000',
      Hostname: 'shop',
      Labels: { role: 'web' },
      HostConfig: { RestartPolicy: { Name: 'always' } },
    });
  });

  it('keeps the command beside an entrypoint of its own', () => {
    expect(configOf({ config: { Entrypoint: ['/own'] } })).toMatchObject({
      Entrypoint: ['/own'],
      Cmd: ['serve'],
    });
  });

  it.each([null, []])(
    'keeps a container without the entrypoint of its image: %j',
    (Entrypoint) => {
      expect(configOf({ config: { Entrypoint } })).toMatchObject({
        Entrypoint: [''],
        Cmd: ['serve'],
      });
    },
  );

  it('tells one limit of the processors only once', () => {
    const { HostConfig } = configOf({
      host: { NanoCpus: 1e9, CpuPeriod: 100_000, CpuQuota: 100_000 },
    });
    expect(HostConfig).toMatchObject({ NanoCpus: 1e9 });
    expect(HostConfig).not.toHaveProperty('CpuPeriod');
    expect(HostConfig).not.toHaveProperty('CpuQuota');
  });

  it('keeps everything when the old image is gone', () => {
    expect(replaced({}, null).create).toMatchObject({
      Env: image.Env,
      Cmd: image.Cmd,
      WorkingDir: '/app',
    });
  });

  it('takes along the volumes that nobody named', () => {
    const volume = (Name: string, Destination: string, RW = true) => ({
      Type: 'volume',
      Name,
      Destination,
      RW,
    });
    expect(
      configOf({
        host: {
          Binds: ['named:/named:rw'],
          Mounts: [{ Type: 'volume', Target: '/mounted' }],
        },
        mounts: [
          volume('named', '/named'),
          volume('a1', '/data'),
          volume('b2', '/read', false),
          volume('c3', '/mounted'),
          { Type: 'bind', Source: '/srv', Destination: '/srv' },
        ],
      }).HostConfig,
    ).toMatchObject({
      Binds: ['named:/named:rw', 'a1:/data:rw', 'b2:/read:ro'],
      Mounts: [{ Type: 'volume', Target: '/mounted', Source: 'c3' }],
    });
  });

  it('finds the volume of a path however it was written', () => {
    const { HostConfig } = configOf({
      host: {
        Binds: ['/data', 'named:/named/:ro'],
        Mounts: [{ Type: 'volume', Target: '/mounted/' }],
      },
      mounts: [
        { Type: 'volume', Name: 'a1', Destination: '/data' },
        { Type: 'volume', Name: 'named', Destination: '/named' },
        { Type: 'volume', Name: 'c3', Destination: '/mounted' },
      ],
    });
    expect(HostConfig).toMatchObject({
      Binds: ['named:/named/:ro', 'a1:/data:rw'],
      Mounts: [{ Target: '/mounted/', Source: 'c3' }],
    });
  });

  it('joins the same networks with the same addresses and names', () => {
    const { create, connect } = replaced({
      host: { NetworkMode: 'shop' },
      networks: {
        shop: {
          NetworkID: 'n1',
          Aliases: ['web', fakeId('web').slice(0, 12)],
          IPAMConfig: { IPv4Address: '172.20.0.9' },
          MacAddress: '02:42:ac:14:00:09',
          IPAddress: '172.20.0.9',
        },
        lab: { NetworkID: 'n2', MacAddress: 'aa:bb:cc:dd:ee:ff' },
      },
    });
    expect(create.NetworkingConfig).toEqual({
      EndpointsConfig: {
        shop: {
          Aliases: ['web'],
          IPAMConfig: { IPv4Address: '172.20.0.9' },
        },
      },
    });
    expect(connect).toEqual([
      { network: 'lab', endpoint: { MacAddress: 'aa:bb:cc:dd:ee:ff' } },
    ]);
  });

  it('asks for no names on the default bridge, which has none', () => {
    const { create } = replaced({
      host: { NetworkMode: 'default' },
      networks: { bridge: { Aliases: ['web'] } },
    });
    expect(create.NetworkingConfig).toEqual({
      EndpointsConfig: { bridge: {} },
    });
  });

  describe('of a container that was detached from its first network', () => {
    const lab = { NetworkID: 'n2', IPAMConfig: { IPv4Address: '172.21.0.9' } };

    it.each(['shop', 'n1', 'default', 'bridge'])(
      'starts it on one it is still on instead of %s',
      (NetworkMode) => {
        const { create, connect } = replaced({
          host: { NetworkMode, CpuShares: 512 },
          networks: { lab, spare: { NetworkID: 'n3' } },
        });
        expect(create.HostConfig).toMatchObject({
          NetworkMode: 'lab',
          CpuShares: 512,
        });
        expect(create.NetworkingConfig).toEqual({
          EndpointsConfig: { lab: { IPAMConfig: lab.IPAMConfig } },
        });
        expect(connect).toEqual([{ network: 'spare', endpoint: {} }]);
      },
    );

    it('gives it no network when it has none left', () => {
      const { create, connect } = replaced({ host: { NetworkMode: 'shop' } });
      expect(create.HostConfig?.NetworkMode).toBe('none');
      expect(create).not.toHaveProperty('NetworkingConfig');
      expect(connect).toEqual([]);
    });
  });

  it.each(['shop', 'n1'])('stays on its first network, called %s', (mode) => {
    const { create } = replaced({
      host: { NetworkMode: mode },
      networks: { lab: { NetworkID: 'n2' }, shop: { NetworkID: 'n1' } },
    });
    expect(create.HostConfig?.NetworkMode).toBe(mode);
  });

  it.each(['host', 'none', 'container:vpn', 'pasta', 'slirp4netns:mtu=1500'])(
    'keeps the mode %s, which has no networks',
    (NetworkMode) => {
      const { create, connect } = replaced({
        host: { NetworkMode },
        networks: { [NetworkMode]: {} },
      });
      expect(create.HostConfig?.NetworkMode).toBe(NetworkMode);
      expect(create).not.toHaveProperty('NetworkingConfig');
      expect(connect).toEqual([]);
    },
  );

  it('has no network or host name of its own in the network of another', () => {
    const { create, connect } = replaced({
      config: { Hostname: 'vpn', ExposedPorts: { '81/tcp': {} } },
      host: { NetworkMode: 'container:vpn' },
    });
    expect(create).not.toHaveProperty('Hostname');
    expect(create).not.toHaveProperty('ExposedPorts');
    expect(create).not.toHaveProperty('NetworkingConfig');
    expect(connect).toEqual([]);
  });

  it('writes links as a request has them, and no file for the id', () => {
    const { HostConfig } = configOf({
      host: { Links: ['/db:/web/database'], ContainerIDFile: '/run/web.cid' },
    });
    expect(HostConfig?.Links).toEqual(['db:database']);
    expect(HostConfig).not.toHaveProperty('ContainerIDFile');
  });

  it('tells Compose about the new image', () => {
    expect(
      configOf({ config: { Labels: { 'com.docker.compose.image': 'old' } } })
        .Labels,
    ).toEqual({ 'com.docker.compose.image': 'sha256:new' });
  });
});
