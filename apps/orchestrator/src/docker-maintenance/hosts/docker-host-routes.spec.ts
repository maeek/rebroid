import { EngineError } from '@rebroid/engine-adapter/contracts';
import { serveControllers } from '../../feature-flags/testing/serve-controllers';
import { AndroidAppsFacadeService } from '../../android-apps/services/android-apps-facade.service';
import { DOCKER_HOSTS } from '../../docker/contracts/docker-hosts.port';
import { DOCKER_CONTAINER_ACCESS } from '../../docker/contracts/docker-container-access.port';
import {
  DOCKER_PLATFORM_CONTAINERS,
  type AdmitPlatformContainerChange,
} from '../../docker/contracts/docker-platform-containers.port';
import { DOCKER_PLATFORM_IMAGES } from '../../docker/contracts/docker-platform-images.port';
import { DOCKER_PLATFORM_NETWORKS } from '../../docker/contracts/docker-platform-networks.port';
import { DOCKER_VOLUME_SIZES } from '../../docker/contracts/docker-volume-sizes.port';
import { describeFeatureGuardSweep } from '../../feature-flags/testing/feature-guard-sweep';
import { HttpErrorEnvelopeFilter } from '../../platform/http-error-envelope.filter';
import { HOST_DISK } from '../../host-disk/contracts/host-disk.port';
import { INSTANCE_ADMISSION } from '../../instance-admission/contracts/instance-admission.port';
import { AutomaticUpdateSettingsService } from '../automatic-updates/automatic-update-settings.service';
import { AutomaticUpdatesRepository } from '../automatic-updates/automatic-updates.repository';
import { DockerContainerEditsController } from '../containers/controllers/docker-container-edits.controller';
import { DockerContainerUpdatesController } from '../containers/controllers/docker-container-updates.controller';
import { DockerContainerEditService } from '../containers/services/docker-container-edit.service';
import { DockerContainerUpdateService } from '../containers/services/docker-container-update.service';
import { DockerMaintenanceContainersController } from '../containers/controllers/docker-maintenance-containers.controller';
import { DockerMaintenanceContainerCommandService } from '../containers/services/docker-maintenance-container-command.service';
import { DockerMaintenanceContainerQueryService } from '../containers/services/docker-maintenance-container-query.service';
import { ContainerMetricsService } from '../metrics/container-metrics.service';
import { DockerMaintenanceImagesController } from '../images/controllers/docker-maintenance-images.controller';
import { DockerImageUpdateService } from '../images/services/docker-image-update.service';
import { DockerMaintenanceImageQueryService } from '../images/services/docker-maintenance-image-query.service';
import { DockerMaintenanceNetworksController } from '../networks/controllers/docker-maintenance-networks.controller';
import { DockerMaintenanceVolumesController } from '../volumes/controllers/docker-maintenance-volumes.controller';
import { DockerMaintenanceVolumeQueryService } from '../volumes/services/docker-maintenance-volume-query.service';
import { ImageRegistryService } from '../registry/image-registry.service';
import { DockerHostsController } from './docker-hosts.controller';
import { RemoteDockerCommandService } from './remote-docker-command.service';
import { RemoteDockerQueryService } from './remote-docker-query.service';
import {
  farHostId,
  localDeviceId,
  openRemoteHost,
} from './testing/remote-host';

/** Answers every method with its own name and what it was asked for, and counts the calls. */
const localPort = (...methods: string[]) =>
  Object.fromEntries(
    methods.map((method) => [
      method,
      jest.fn(async (...args: unknown[]) => ({ method, args })),
    ]),
  );

const changes = {
  ports: [],
  env: { set: { PASSWORD: 'hunter2' }, remove: [] },
};
const edit = { containerId: 'db', changes, acceptNewImage: false };
const copy = { name: 'db-2', start: false, changes, acceptNewImage: false };

const openRoutes = async () => {
  const far = openRemoteHost();
  /** Runs a change the way the local port does for a device. */
  const admitted =
    (method: string) =>
    async (id: string, ...rest: unknown[]) => {
      const admit = rest.at(-1) as AdmitPlatformContainerChange;
      await admit({ id, applicationId: localDeviceId }, async () => undefined);
      return { method, id };
    };
  const containers = {
    ...localPort(
      'getPlatformContainerLogs',
      'getPlatformContainerStats',
      'getPlatformContainerProcesses',
      'startPlatformContainer',
      'changePlatformContainer',
      'renamePlatformContainer',
      'startPlatformContainerUpdate',
      'getPlatformContainerUpdate',
      'getPlatformContainerSettings',
      'startPlatformContainerEdit',
      'copyPlatformContainer',
    ),
    listPlatformContainers: jest.fn(async () => []),
    ordinaryContainer: jest.fn(async (id: string) => id),
    getPlatformContainerDetails: jest.fn(async (id: string) => ({
      container: { id, names: [id] },
      inspect: { Config: { Image: 'postgres:17' }, HostConfig: {} },
    })),
    stopPlatformContainer: jest.fn(admitted('stop')),
    removePlatformContainer: jest.fn(admitted('remove')),
  };
  const containerQueries = {
    ...localPort('getContainerSummary'),
    listContainers: jest.fn(async () => []),
    getContainer: jest.fn(async (id: string) => ({
      container: { id, names: [id] },
    })),
  };
  const images = {
    ...localPort('removePlatformImage'),
    listPlatformImages: jest.fn(async () => []),
  };
  const localImage = { id: 'sha256:local', repoTags: [], repoDigests: [] };
  const imageQueries = {
    listImages: jest.fn(async () => [localImage]),
    getImage: jest.fn(async () => ({ image: localImage })),
  };
  const networks = localPort(
    'listPlatformNetworks',
    'getPlatformNetworkDetails',
    'detachPlatformNetworkContainer',
    'connectPlatformNetworkContainer',
    'removePlatformNetwork',
  );
  const volumeQueries = localPort('listVolumes', 'getVolume', 'removeVolume');
  const sizes = localPort(
    'requestVolumeSizeMeasurement',
    'cancelVolumeSizeMeasurement',
  );
  /** Belongs to every host, so its calls are not those of the local one. */
  const automatic = {
    ofHost: async () => [],
    set: async () => undefined,
    find: async () => ({ enabled: true, delayDays: 3, checkedAt: null }),
    resultOf: () => null,
    forget: async () => undefined,
  };
  const android = {
    applyPlatformContainerChange: jest.fn(
      (_deviceId: string, _containerId: string, change: () => Promise<void>) =>
        change(),
    ),
  };
  const app = await serveControllers({
    controllers: [
      DockerHostsController,
      DockerMaintenanceContainersController,
      DockerContainerUpdatesController,
      DockerContainerEditsController,
      DockerMaintenanceImagesController,
      DockerMaintenanceNetworksController,
      DockerMaintenanceVolumesController,
    ],
    providers: [
      RemoteDockerQueryService,
      RemoteDockerCommandService,
      DockerMaintenanceContainerCommandService,
      DockerContainerUpdateService,
      DockerContainerEditService,
      DockerImageUpdateService,
      ImageRegistryService,
      AutomaticUpdateSettingsService,
      { provide: AutomaticUpdatesRepository, useValue: automatic },
      {
        provide: ContainerMetricsService,
        useValue: {
          withUsage: async (_host: string, rows: Promise<object[]>) =>
            (await rows).map((row) => ({ ...row, usage: null })),
        },
      },
      { provide: HOST_DISK, useValue: { assertRoom: async () => {} } },
      {
        provide: INSTANCE_ADMISSION,
        useValue: {
          admit: (_work: string, operation: () => unknown) => operation(),
          track: () => {},
        },
      },
      { provide: DOCKER_HOSTS, useValue: far.hosts },
      { provide: AndroidAppsFacadeService, useValue: android },
      {
        provide: DOCKER_CONTAINER_ACCESS,
        useValue: { markOwnServices: async (rows: unknown) => rows },
      },
      { provide: DOCKER_PLATFORM_CONTAINERS, useValue: containers },
      { provide: DOCKER_PLATFORM_IMAGES, useValue: images },
      { provide: DOCKER_PLATFORM_NETWORKS, useValue: networks },
      { provide: DOCKER_VOLUME_SIZES, useValue: sizes },
      {
        provide: DockerMaintenanceContainerQueryService,
        useValue: containerQueries,
      },
      { provide: DockerMaintenanceImageQueryService, useValue: imageQueries },
      { provide: DockerMaintenanceVolumeQueryService, useValue: volumeQueries },
    ],
    logger: false,
    beforeInit: (app) => {
      app.useGlobalFilters(new HttpErrorEnvelopeFilter());
    },
  });
  const send = async (
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    path: string,
  ) => {
    const { statusCode, body } = await app.inject({
      method,
      url: `/platform/docker/${path}`,
      ...(path.endsWith('/rename') && { payload: { name: 'shop' } }),
      ...((path.endsWith('/container-updates') ||
        path.endsWith('/networks/empty/containers')) && {
        payload: { containerId: 'db' },
      }),
      ...(path.endsWith('/container-edits') && { payload: edit }),
      ...(path.endsWith('/copies') && { payload: copy }),
      ...(path.endsWith('/automatic-updates') && {
        payload: { enabled: true, delayDays: 3 },
      }),
    });
    return { statusCode, body: JSON.parse(body) as unknown };
  };
  const localMocks = [
    containers,
    containerQueries,
    images,
    imageQueries,
    networks,
    volumeQueries,
    sizes,
    android,
  ].flatMap((port) => Object.values(port) as jest.Mock[]);
  const localCalls = () =>
    localMocks.reduce((count, mock) => count + mock.mock.calls.length, 0);
  return { app, far, android, send, localCalls };
};

const image = encodeURIComponent('postgres:17');

/** Every route that another host has too. */
const shared = [
  ['GET', 'containers'],
  ['GET', 'containers/db'],
  ['GET', 'containers/db/summary'],
  ['GET', 'containers/db/logs?tail=30&sinceSeconds=60'],
  ['GET', 'containers/db/stats'],
  ['GET', 'containers/db/processes'],
  ['POST', 'containers/web/start'],
  ['POST', 'containers/device/stop'],
  ['POST', 'containers/web/restart'],
  ['POST', 'containers/db/kill'],
  ['POST', 'containers/db/pause'],
  ['POST', 'containers/db/unpause'],
  ['POST', 'containers/db/rename'],
  ['DELETE', 'containers/device?force=true'],
  ['POST', 'container-updates/check'],
  ['POST', 'container-updates'],
  ['GET', 'containers/db/settings'],
  ['POST', 'container-edits'],
  ['POST', 'containers/db/copies'],
  ['PUT', 'containers/db/automatic-updates'],
  ['GET', 'images'],
  ['POST', 'images/check'],
  ['GET', `images/${image}`],
  ['DELETE', `images/${image}?force=true`],
  ['GET', 'networks'],
  ['GET', 'networks/lab'],
  ['POST', 'networks/empty/containers'],
  ['DELETE', 'networks/lab/containers/db'],
  ['DELETE', 'networks/empty'],
  ['GET', 'volumes'],
  ['GET', 'volumes/data'],
  ['DELETE', 'volumes/old'],
] as const;

const localOnly = [
  ['POST', 'volumes/sizes/refresh'],
  ['POST', 'volumes/sizes/cancel'],
] as const;

describe('the routes of Docker resources by host', () => {
  let routes: Awaited<ReturnType<typeof openRoutes>>;

  beforeEach(async () => {
    routes = await openRoutes();
  });

  afterEach(() => routes.app.close());

  it.each([...shared, ...localOnly])(
    'answers %s %s for the local host',
    async (method, path) => {
      const { send, far, localCalls } = routes;
      const { statusCode } = await send(method, `hosts/local/${path}`);
      expect(statusCode).toBeLessThan(300);
      expect(localCalls()).toBeGreaterThan(0);
      expect(far.engine.calls).toEqual([]);
    },
  );

  it.each([...shared, ...localOnly])(
    'has no %s %s without a host',
    async (method, path) => {
      const { send, far, localCalls } = routes;
      await expect(send(method, path)).resolves.toMatchObject({
        statusCode: 404,
      });
      expect(localCalls()).toBe(0);
      expect(far.engine.calls).toEqual([]);
    },
  );

  it.each(shared)(
    'answers %s %s for another host without anything local',
    async (method, path) => {
      const { send, localCalls } = routes;
      const { statusCode } = await send(method, `hosts/${farHostId}/${path}`);
      expect(statusCode).toBeLessThan(300);
      expect(localCalls()).toBe(0);
    },
  );

  it('admits a change of a device only on the local host', async () => {
    const { send, android, far } = routes;
    await send('POST', `hosts/${farHostId}/containers/device/stop`);
    await send('DELETE', `hosts/${farHostId}/containers/device?force=true`);
    expect(far.callsOf('containers.stop')).toBe(1);
    expect(far.callsOf('containers.remove')).toBe(1);
    expect(android.applyPlatformContainerChange).not.toHaveBeenCalled();

    await send('POST', 'hosts/local/containers/device/stop');
    expect(android.applyPlatformContainerChange).toHaveBeenCalledWith(
      localDeviceId,
      'device',
      expect.any(Function),
    );
  });

  it.each([
    ...localOnly,
    ['GET', 'metrics'],
    ['GET', 'operation-limits'],
    ['POST', 'images/prune'],
  ] as const)('has no %s %s on another host', async (method, path) => {
    const { send, far, localCalls } = routes;
    const { statusCode } = await send(method, `hosts/${farHostId}/${path}`);
    expect(statusCode).toBe(404);
    expect(localCalls()).toBe(0);
    expect(far.engine.calls).toEqual([]);
  });

  it.each(['LOCAL', 'attic', `${farHostId}x`, '..%2Flocal', '%20'])(
    'knows no host %s and asks nobody',
    async (hostId) => {
      const { send, far, localCalls } = routes;
      for (const [method, path] of [...shared, ...localOnly])
        await expect(
          send(method, `hosts/${hostId}/${path}`),
        ).resolves.toMatchObject({ statusCode: 404 });
      expect(localCalls()).toBe(0);
      expect(far.engine.calls).toEqual([]);
    },
  );

  it('does not know a host that was removed', async () => {
    await expect(
      routes.send('GET', `hosts/${localDeviceId}/containers`),
    ).resolves.toMatchObject({
      statusCode: 404,
      body: { message: 'There is no Docker host with this id.' },
    });
  });

  it('says that a change may have been made, and sends it once', async () => {
    const { send, far } = routes;
    far.engine.fail(
      'containers.stop',
      new EngineError('connection-lost', undefined, {
        cause: new Error('the words of the engine'),
      }),
    );
    await expect(
      send('POST', `hosts/${farHostId}/containers/db/stop`),
    ).resolves.toEqual({
      statusCode: 503,
      body: {
        statusCode: 503,
        code: expect.any(String),
        message:
          'The host did not answer, so the change may have been made. Refresh to see the current state.',
      },
    });
    expect(far.callsOf('containers.stop')).toBe(1);
  });

  it('takes a number of days that can be waited', async () => {
    const { app, localCalls, far } = routes;
    for (const host of ['local', farHostId])
      for (const payload of [
        { enabled: true },
        { enabled: true, delayDays: -1 },
        { enabled: true, delayDays: 1.5 },
        { enabled: true, delayDays: 31 },
      ])
        await expect(
          app.inject({
            method: 'PUT',
            url: `/platform/docker/hosts/${host}/containers/db/automatic-updates`,
            payload,
          }),
        ).resolves.toMatchObject({ statusCode: 400 });
    expect(localCalls()).toBe(0);
    expect(far.engine.calls).toEqual([]);
  });

  it('refuses a name that Docker would not allow', async () => {
    const { app, localCalls, far } = routes;
    for (const host of ['local', farHostId])
      for (const name of ['', 'a', '../x', 'a b', '-web'])
        await expect(
          app.inject({
            method: 'POST',
            url: `/platform/docker/hosts/${host}/containers/db/rename`,
            payload: { name },
          }),
        ).resolves.toMatchObject({ statusCode: 400 });
    expect(localCalls()).toBe(0);
    expect(far.engine.calls).toEqual([]);
  });

  it('connects a container with what was asked for, and nothing malformed', async () => {
    const { app, localCalls, far } = routes;
    const connect = (host: string, payload: object) =>
      app.inject({
        method: 'POST',
        url: `/platform/docker/hosts/${host}/networks/empty/containers`,
        payload: { containerId: 'db', ...payload },
      });
    for (const host of ['local', farHostId])
      for (const wrong of [
        { ipv4Address: '172.20.0' },
        { ipv6Address: '172.20.0.9' },
        { aliases: ['a b'] },
        { force: true },
      ])
        await expect(connect(host, wrong)).resolves.toMatchObject({
          statusCode: 400,
        });
    expect(localCalls()).toBe(0);
    expect(far.engine.calls).toEqual([]);

    const wanted = { ipv4Address: '172.20.0.9', aliases: ['store'] };
    const answer = await connect('local', wanted);
    expect(JSON.parse(answer.body)).toMatchObject({
      args: ['empty', 'db', { ...wanted, ipv6Address: null }],
    });
    await connect(farHostId, wanted);
    expect(far.engine.calls).toEqual([
      {
        method: 'networks.connect',
        args: [
          { hostId: farHostId, id: 'empty' },
          'db',
          { ...wanted, ipv6Address: null },
        ],
      },
    ]);
  });

  it('answers why a container could not be connected', async () => {
    const { app, far } = routes;
    const message = '172.20.0.9 is the gateway of lab.';
    far.engine.fail('networks.connect', new EngineError('refused', message));
    const answer = await app.inject({
      method: 'POST',
      url: `/platform/docker/hosts/${farHostId}/networks/empty/containers`,
      payload: { containerId: 'db', ipv4Address: '172.20.0.9' },
    });
    expect(answer.statusCode).toBe(409);
    expect(JSON.parse(answer.body)).toMatchObject({
      code: 'docker_change_failed',
      message,
    });
  });

  it('passes an edit and a copy on, and names no value it refuses', async () => {
    const { app, send, localCalls, far } = routes;
    const post = (host: string, path: string, payload: object) =>
      app.inject({
        method: 'POST',
        url: `/platform/docker/hosts/${host}/${path}`,
        payload,
      });
    const wrong = {
      ...changes,
      env: { set: { PASSWORD: 'hunter2\0' }, remove: [] },
    };
    for (const host of ['local', farHostId])
      for (const [path, payload] of [
        ['container-edits', { ...edit, changes: wrong }],
        ['container-edits', { ...edit, changes: { privileged: true } }],
        ['containers/db/copies', { ...copy, changes: wrong }],
        ['containers/db/copies', { ...copy, name: '../db' }],
      ] as const) {
        const { statusCode, body } = await post(host, path, payload);
        expect(statusCode).toBe(400);
        expect(body).not.toContain('hunter2');
      }
    expect(localCalls()).toBe(0);
    expect(far.engine.calls).toEqual([]);

    await expect(
      send('POST', 'hosts/local/container-edits'),
    ).resolves.toMatchObject({
      body: { args: ['db', { changes, acceptNewImage: false }] },
    });
    await send('POST', `hosts/${farHostId}/container-edits`);
    await send('POST', `hosts/${farHostId}/containers/web/copies`);
    expect(far.engine.calls).toEqual([
      {
        method: 'containers.startEdit',
        args: [
          { hostId: farHostId, id: 'db' },
          { changes, acceptNewImage: false },
        ],
      },
      {
        method: 'containers.copy',
        args: [{ hostId: farHostId, id: 'web' }, copy],
      },
    ]);
  });

  it('refuses a bad log query for every host', async () => {
    for (const host of ['local', farHostId])
      await expect(
        routes.send('GET', `hosts/${host}/containers/db/logs?tail=none`),
      ).resolves.toMatchObject({ statusCode: 400 });
    expect(routes.far.readRemoteLogs).not.toHaveBeenCalled();
  });
});

describeFeatureGuardSweep('Docker host feature guard', [
  ['Docker hosts', DockerHostsController, 'feature.docker', null],
]);
