import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type Dockerode from 'dockerode';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { isEngineUnavailable } from '../../../common/errors/engine-unavailable';
import { isRequestRejection } from '../../../common/errors/request-rejected.error';
import {
  SubnetInUseError,
  type ManagedContainerSpec,
} from '../../contracts/managed-containers.port';
import {
  openFakeEngine,
  type ContainerFields,
} from '../../testing/fake-container-engine';
import { DockerContainerLifecycleService } from './docker-container-lifecycle.service';
import { DockerManagedContainerService } from './docker-managed-container.service';

const owner = { kind: 'container-workspace', id: 'workspace-1' };
const digest = `sha256:${'a'.repeat(64)}`;
const labelsOf = (component: string, changed: Record<string, string> = {}) => ({
  'com.rebroid.managed': 'true',
  'com.rebroid.application-id': 'workspace-1',
  'com.rebroid.kind': 'container-workspace',
  'com.rebroid.component': component,
  'com.rebroid.resource-prefix': 'rebroid',
  ...changed,
});
const spec: ManagedContainerSpec = {
  owner,
  name: 'workspace',
  image: `linuxserver/webtop@${digest}`,
  env: ['TOKEN=value'],
  exposedTcpPorts: [3000],
  network: { name: 'workspace-net', ipv4: '10.213.0.18' },
  volumes: [{ name: 'workspace-home', target: '/config' }],
  requiredDevices: [],
  optionalDevices: [],
  securityOptions: ['no-new-privileges'],
};
const mapping = (path: string) => ({
  PathOnHost: path,
  PathInContainer: path,
  CgroupPermissions: 'rwm',
});

/** Labels of everything the owner must not reach. */
const foreign = [
  ['another kind', { 'com.rebroid.kind': 'android' }],
  ['no kind', { 'com.rebroid.kind': '' }],
  ['another machine', { 'com.rebroid.application-id': 'workspace-2' }],
  ['another installation', { 'com.rebroid.resource-prefix': 'staging' }],
  ['no Rebroid', { 'com.rebroid.managed': 'false' }],
] as const;

describe('managed containers', () => {
  let world: Awaited<ReturnType<typeof openFakeEngine>>;
  let containers: DockerManagedContainerService;
  let networks: Partial<Dockerode.NetworkInspectInfo>[];
  let volumes: { Name: string; Labels: Record<string, string> }[];
  const ensureImage = vi.fn();

  const answer = (response: ServerResponse, status: number, value: unknown) => {
    response.writeHead(status, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(value));
  };
  const nameIn = (request: IncomingMessage) =>
    decodeURIComponent((request.url ?? '').split('?')[0].split('/').pop()!);
  const put = (labels: Record<string, string>, fields: ContainerFields = {}) =>
    world.put({
      name: 'workspace',
      labels,
      image: spec.image,
      host: { NetworkMode: 'workspace-net' },
      ...fields,
    });
  /** The bodies the engine was asked to create a container with. */
  const created: Dockerode.ContainerCreateOptions[] = [];
  /** Answers the create requests in turn; the last answer stays. */
  const onCreate = (...answers: [number, unknown][]) =>
    world.on(/^POST \/containers\/create$/, (_request, response, body) => {
      created.push(JSON.parse(body) as Dockerode.ContainerCreateOptions);
      const [status, value] =
        answers[Math.min(created.length, answers.length) - 1];
      answer(response, status, value);
    });
  const changes = () => world.calls.filter((call) => !call.startsWith('GET '));

  beforeEach(async () => {
    world = await openFakeEngine();
    created.length = 0;
    networks = [
      {
        Id: 'network-1',
        Name: 'workspace-net',
        Labels: labelsOf('network'),
        IPAM: {
          Driver: 'default',
          Config: [{ Subnet: '10.213.0.16/28', Gateway: '10.213.0.17' }],
        },
      },
    ];
    volumes = [{ Name: 'workspace-home', Labels: labelsOf('volume') }];
    world.on(/^GET \/networks$/, (_request, response) =>
      answer(response, 200, networks),
    );
    world.on(/^DELETE \/networks\//, (request, response) => {
      networks = networks.filter(({ Id }) => Id !== nameIn(request));
      answer(response, 200, {});
    });
    world.on(/^GET \/volumes\//, (request, response) => {
      const volume = volumes.find(({ Name }) => Name === nameIn(request));
      if (volume) answer(response, 200, volume);
      else answer(response, 404, { message: 'no such volume' });
    });
    world.on(/^DELETE \/volumes\//, (request, response) => {
      volumes = volumes.filter(({ Name }) => Name !== nameIn(request));
      response.writeHead(204).end();
    });
    ensureImage.mockReset().mockResolvedValue(undefined);
    containers = new DockerManagedContainerService(
      world.engine,
      { ensureImage } as never,
      new DockerContainerLifecycleService(world.engine),
    );
  });

  afterEach(() => {
    world.close();
  });

  describe('creating a container', () => {
    it('sends only what the request names, without anything of Android', async () => {
      onCreate([201, { Id: 'created' }]);

      await expect(
        containers.create({
          ...spec,
          command: ['/init'],
          dnsServers: ['1.1.1.1'],
          labels: { 'com.example.extra': 'yes' },
          memoryBytes: 2_147_483_648,
          cpus: 1.5,
          disableIpv6: true,
          shmBytes: 1_073_741_824,
          pidsLimit: 2048,
          capDrop: ['ALL'],
          capAdd: ['CHOWN', 'KILL'],
          logLimit: { maxSize: '10m', maxFiles: 3 },
        }),
      ).resolves.toBe('created');

      expect(ensureImage).toHaveBeenCalledWith(spec.image);
      // The environment holds secrets, so nothing but the name is in the URL.
      expect(changes()).toEqual(['POST /containers/create?name=workspace']);
      expect(created).toEqual([
        {
          Image: spec.image,
          name: 'workspace',
          Cmd: ['/init'],
          Env: ['TOKEN=value'],
          ExposedPorts: { '3000/tcp': {} },
          Labels: { ...labelsOf('runtime'), 'com.example.extra': 'yes' },
          HostConfig: {
            NetworkMode: 'workspace-net',
            PublishAllPorts: false,
            AutoRemove: false,
            RestartPolicy: { Name: 'no' },
            Dns: ['1.1.1.1'],
            Mounts: [
              { Type: 'volume', Source: 'workspace-home', Target: '/config' },
            ],
            Memory: 2_147_483_648,
            MemorySwap: 2_147_483_648,
            CpuPeriod: 100_000,
            CpuQuota: 150_000,
            CpuShares: 1536,
            Sysctls: {
              'net.ipv6.conf.all.disable_ipv6': '1',
              'net.ipv6.conf.default.disable_ipv6': '1',
            },
            SecurityOpt: ['no-new-privileges'],
            ShmSize: 1_073_741_824,
            PidsLimit: 2048,
            CapDrop: ['ALL'],
            CapAdd: ['CHOWN', 'KILL'],
            LogConfig: {
              Type: 'json-file',
              Config: { 'max-size': '10m', 'max-file': '3' },
            },
          },
          NetworkingConfig: {
            EndpointsConfig: {
              'workspace-net': { IPAMConfig: { IPv4Address: '10.213.0.18' } },
            },
          },
        },
      ]);
    });

    it('leaves out every limit that was not asked for', async () => {
      onCreate([201, { Id: 'created' }]);
      await containers.create({
        ...spec,
        exposedTcpPorts: [],
        network: { name: 'workspace-net' },
        volumes: [],
        securityOptions: [],
      });
      expect(created[0]).toMatchObject({ ExposedPorts: {} });
      expect(created[0].HostConfig).toEqual({
        NetworkMode: 'workspace-net',
        PublishAllPorts: false,
        AutoRemove: false,
        RestartPolicy: { Name: 'no' },
      });
    });

    it("merges the kind's own security and mounts first and adds no swap limit", async () => {
      onCreate([201, { Id: 'created' }]);
      const bind = {
        Type: 'bind' as const,
        Source: '/sys',
        Target: '/sys',
        ReadOnly: true,
      };
      await containers.createContainer({
        ...spec,
        component: 'runtime',
        memoryBytes: 1024,
        host: () => ({
          Privileged: false,
          CapDrop: ['ALL'],
          Mounts: [bind],
          SecurityOpt: ['label=disable', 'no-new-privileges'],
          NetworkMode: 'host',
        }),
      });
      expect(created[0].HostConfig).toEqual({
        Privileged: false,
        CapDrop: ['ALL'],
        Mounts: [
          bind,
          { Type: 'volume', Source: 'workspace-home', Target: '/config' },
        ],
        NetworkMode: 'workspace-net',
        PublishAllPorts: false,
        AutoRemove: false,
        RestartPolicy: { Name: 'no' },
        Memory: 1024,
        SecurityOpt: ['label=disable', 'no-new-privileges'],
      });
    });

    it('leaves out the optional devices the host lacks', async () => {
      onCreate(
        [
          500,
          {
            message:
              'error gathering device information while adding custom device "/dev/uinput": no such file or directory',
          },
        ],
        [201, { Id: 'created' }],
      );
      await expect(
        containers.create({
          ...spec,
          requiredDevices: [mapping('/dev/dri/renderD128')],
          optionalDevices: [mapping('/dev/uinput'), mapping('/dev/fuse')],
        }),
      ).resolves.toBe('created');
      expect(created.map(({ HostConfig }) => HostConfig?.Devices)).toEqual([
        [
          mapping('/dev/dri/renderD128'),
          mapping('/dev/uinput'),
          mapping('/dev/fuse'),
        ],
        [mapping('/dev/dri/renderD128'), mapping('/dev/fuse')],
      ]);
    });

    it("uses the owner's container that has the name already", async () => {
      const { Id } = put(labelsOf('runtime'));
      await expect(containers.create(spec)).resolves.toBe(Id);
      expect(changes()).toEqual([]);
    });

    it('uses the container of a create that won the name', async () => {
      let winner = '';
      world.on(/^POST \/containers\/create$/, (_request, response) => {
        winner = put(labelsOf('runtime')).Id;
        answer(response, 409, {
          message: 'Conflict. The container name "/workspace" is in use',
        });
      });
      const created = await containers.create(spec);
      expect(created).toBe(winner);
    });

    it('refuses an existing container that the kind does not accept', async () => {
      put(labelsOf('runtime'));
      const host = vi.fn(() => ({}));
      await expect(
        containers.createContainer({
          ...spec,
          component: 'runtime',
          host,
          matches: () => false,
        }),
      ).rejects.toThrow('different configuration');
      expect(host).not.toHaveBeenCalled();
      expect(changes()).toEqual([]);
    });

    it.each(foreign)(
      'refuses the name when its container has %s',
      async (_, label) => {
        put(labelsOf('runtime', label));
        await expect(containers.create(spec)).rejects.toThrow(
          'Docker container workspace does not belong to this machine.',
        );
        expect(changes()).toEqual([]);
      },
    );

    it.each(foreign)(
      'refuses a network and a volume with %s',
      async (_, label) => {
        const [network] = networks;
        networks = [{ ...network, Labels: labelsOf('network', label) }];
        await expect(containers.create(spec)).rejects.toThrow(
          'Docker network workspace-net does not belong to this machine.',
        );
        networks = [network];
        volumes = [
          { Name: 'workspace-home', Labels: labelsOf('volume', label) },
        ];
        await expect(containers.create(spec)).rejects.toThrow(
          'Docker volume workspace-home does not belong to this machine.',
        );
        expect(changes()).toEqual([]);
      },
    );

    it('does not let the engine create a missing volume', async () => {
      volumes = [];
      await expect(containers.create(spec)).rejects.toThrow('does not exist');
      expect(changes()).toEqual([]);
    });
  });

  describe('using a container', () => {
    it('starts, stops and removes the container of its owner', async () => {
      const container = put(labelsOf('runtime'), {
        state: { Running: false, Status: 'created' },
      });
      world.on(/^DELETE \/containers\//, (_request, response) => {
        world.containers.length = 0;
        response.writeHead(204).end();
      });

      await containers.start(owner);
      expect(container.State.Running).toBe(true);
      await containers.stop(owner, 10);
      expect(container.State.Running).toBe(false);
      await containers.remove(owner);
      await expect(containers.inspect(owner)).resolves.toBeNull();

      expect(changes()).toEqual([
        `POST /containers/${container.Id}/start`,
        `POST /containers/${container.Id}/stop?t=10`,
        // `v` takes the volumes without a name, and no other.
        expect.stringMatching(
          new RegExp(`^DELETE /containers/${container.Id}\\?.*\\bv=true\\b`),
        ),
      ]);
    });

    it.each(foreign)('does not touch a container with %s', async (_, label) => {
      put(labelsOf('runtime', label));

      const refused: unknown = await containers
        .start(owner)
        .catch((error: unknown) => error);
      expect(isRequestRejection(refused, 'not_found')).toBe(true);
      await containers.stop(owner, 10);
      await containers.remove(owner);
      await expect(containers.inspect(owner)).resolves.toBeNull();
      expect(changes()).toEqual([]);
    });

    it('reads the state a caller needs', async () => {
      const container = put(labelsOf('runtime'), {
        state: { StartedAt: '2026-12-01T10:00:00.5Z' },
      });
      Object.assign(container.Config, { Env: ['TOKEN=value'] });
      Object.assign(container, {
        NetworkSettings: {
          Networks: { 'workspace-net': { IPAddress: '10.213.0.18' } },
        },
      });
      await expect(containers.inspect(owner)).resolves.toEqual({
        containerId: container.Id,
        startedAt: '2026-12-01T10:00:00.5Z',
        running: true,
        address: '10.213.0.18',
        imageDigest: digest,
        env: ['TOKEN=value'],
      });
    });

    it('reports a container that never ran and has only an image tag', async () => {
      const container = put(labelsOf('runtime'), {
        image: 'linuxserver/webtop:latest',
        state: {
          Running: false,
          Status: 'created',
          StartedAt: '0001-01-01T00:00:00Z',
        },
      });
      Object.assign(container, {
        NetworkSettings: { Networks: { 'workspace-net': { IPAddress: '' } } },
      });
      await expect(containers.inspect(owner)).resolves.toEqual({
        containerId: container.Id,
        startedAt: null,
        running: false,
        address: null,
        imageDigest: null,
        env: [],
      });
    });

    it('lists the containers of one kind in this installation', async () => {
      const own = put(labelsOf('runtime'));
      foreign.forEach(([, label], index) =>
        put(labelsOf('runtime', label), { name: `other-${index}` }),
      );
      put(labelsOf('helper'), { name: 'helper' });

      const listed = await containers.list(owner.kind);
      expect(listed.map(({ ownerId }) => ownerId)).toEqual([
        'workspace-1',
        'workspace-2',
      ]);
      expect(listed[0]).toEqual({
        ownerId: 'workspace-1',
        containerId: own.Id,
        name: 'workspace',
        running: true,
      });
    });
  });

  describe('networks', () => {
    const network = {
      name: 'workspace-net',
      subnet: '10.213.0.16/28',
      gateway: '10.213.0.17',
    };

    it("keeps the owner's network with the same subnet", async () => {
      await containers.createNetwork(owner, network);
      expect(changes()).toEqual([]);
    });

    it('refuses the name when its network has another subnet', async () => {
      await expect(
        containers.createNetwork(owner, {
          ...network,
          subnet: '10.213.0.32/28',
          gateway: '10.213.0.33',
        }),
      ).rejects.toThrow('another subnet');
      expect(changes()).toEqual([]);
    });

    it('creates a missing network and says when its subnet is taken', async () => {
      networks = [];
      const answers: [number, unknown][] = [
        [201, { Id: 'network-2' }],
        [
          403,
          { message: 'Pool overlaps with other one on this address space' },
        ],
      ];
      world.on(/^POST \/networks\/create$/, (_request, response) =>
        answer(response, ...answers.shift()!),
      );
      await containers.createNetwork(owner, network);
      await expect(
        containers.createNetwork(owner, network),
      ).rejects.toBeInstanceOf(SubnetInUseError);
    });

    it.each(foreign)('leaves a network with %s alone', async (_, label) => {
      networks = [{ ...networks[0], Labels: labelsOf('network', label) }];
      await expect(containers.createNetwork(owner, network)).rejects.toThrow(
        'does not belong to this machine',
      );
      await containers.removeNetwork(owner);
      expect(changes()).toEqual([]);
    });

    it("removes the owner's network by its id", async () => {
      await containers.removeNetwork(owner);
      await containers.removeNetwork(owner);
      expect(changes()).toEqual(['DELETE /networks/network-1']);
    });
  });

  describe('volumes', () => {
    it('creates a labelled volume once', async () => {
      volumes = [];
      world.on(/^POST \/volumes\/create$/, (_request, response, body) => {
        const volume = JSON.parse(body) as (typeof volumes)[number];
        volumes.push(volume);
        answer(response, 201, volume);
      });
      await containers.createVolume(owner, 'workspace-home');
      await containers.createVolume(owner, 'workspace-home');
      expect(volumes).toEqual([
        { Name: 'workspace-home', Labels: labelsOf('volume') },
      ]);
      expect(changes()).toHaveLength(1);
    });

    it('refuses a volume that someone else created first', async () => {
      volumes = [];
      // The engine answers a create for a name that exists with the existing volume.
      world.on(/^POST \/volumes\/create$/, (_request, response) => {
        volumes.push({ Name: 'workspace-home', Labels: {} });
        answer(response, 201, volumes[0]);
      });
      await expect(
        containers.createVolume(owner, 'workspace-home'),
      ).rejects.toThrow('does not belong to this machine');
    });

    it.each(foreign)('leaves a volume with %s alone', async (_, label) => {
      volumes = [{ Name: 'workspace-home', Labels: labelsOf('volume', label) }];
      await expect(
        containers.createVolume(owner, 'workspace-home'),
      ).rejects.toThrow('does not belong to this machine');
      await expect(
        containers.removeVolume(owner, 'workspace-home'),
      ).rejects.toThrow('does not belong to this machine');
      expect(changes()).toEqual([]);
    });

    it('removes its volume, and nothing when it is gone', async () => {
      await containers.removeVolume(owner, 'workspace-home');
      await containers.removeVolume(owner, 'workspace-home');
      expect(changes()).toEqual(['DELETE /volumes/workspace-home']);
    });
  });

  it('never reports a resource as gone while the engine is away', async () => {
    put(labelsOf('runtime'));
    world.close();
    const answers = await Promise.all(
      [
        () => containers.create(spec),
        () => containers.start(owner),
        () => containers.stop(owner, 10),
        () => containers.remove(owner),
        () => containers.inspect(owner),
        () => containers.list(owner.kind),
        () =>
          containers.createNetwork(owner, {
            name: 'workspace-net',
            subnet: '10.213.0.16/28',
            gateway: '10.213.0.17',
          }),
        () => containers.removeNetwork(owner),
        () => containers.createVolume(owner, 'workspace-home'),
        () => containers.removeVolume(owner, 'workspace-home'),
      ].map((ask) =>
        ask().then(
          () => 'answered',
          (error: unknown) => isEngineUnavailable(error),
        ),
      ),
    );
    expect(answers).toEqual(Array.from({ length: 10 }, () => true));
  });
});
