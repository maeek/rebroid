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
