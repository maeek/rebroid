import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  vi,
  type Mock,
} from 'vitest';
import {
  requestSourceHeader,
  requestSources,
} from '@rebroid/core/access/headers';
import { EngineError } from '@rebroid/engine-adapter/contracts';
import { serveControllers } from '../../feature-flags/testing/serve-controllers';
import { AndroidAppsFacadeService } from '../../android-apps/services/android-apps-facade.service';
import { DOCKER_HOSTS } from '../../docker/contracts/docker-hosts.port';
import { DOCKER_CONTAINER_ACCESS } from '../../docker/contracts/docker-container-access.port';
import {
  DOCKER_PLATFORM_CONTAINERS,
  type AdmitPlatformContainerChange,
} from '../../docker/contracts/docker-platform-containers.port';
import { RequestRejectedError } from '../../common/errors/request-rejected.error';
import { DOCKER_ORDINARY_RESOURCES } from '../../docker/contracts/docker-ordinary-resources.port';
import { DOCKER_PLATFORM_IMAGES } from '../../docker/contracts/docker-platform-images.port';
import { DOCKER_PLATFORM_NETWORKS } from '../../docker/contracts/docker-platform-networks.port';
import { DOCKER_VOLUME_SIZES } from '../../docker/contracts/docker-volume-sizes.port';
import { describeFeatureGuardSweep } from '../../feature-flags/testing/feature-guard-sweep';
import { HttpErrorEnvelopeFilter } from '../../platform/http-error-envelope.filter';
import { HOST_DISK } from '../../host-disk/contracts/host-disk.port';
import { INSTANCE_ADMISSION } from '../../instance-admission/contracts/instance-admission.port';
import { DockerContainerEditsController } from '../containers/controllers/docker-container-edits.controller';
import { DockerContainerUpdatesController } from '../containers/controllers/docker-container-updates.controller';
import { DockerContainerUpdateService } from '../containers/services/docker-container-update.service';
import { DockerMaintenanceContainersController } from '../containers/controllers/docker-maintenance-containers.controller';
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
import { DockerHostResourcesService } from './docker-host-resources.service';
import { HostEnginesService } from './host-engines.service';
import { OwnDockerHostService } from './own-docker-host.service';
import {
  farHostId,
  localDeviceId,
  openRemoteHost,
} from './testing/remote-host';
import { JOB_LOG } from '../../job-log/contracts/job-log.port';
import { jobLogRecorder } from '../../job-log/testing/job-log-recorder';

/** Answers every method with its own name and what it was asked for, and counts the calls. */
const localPort = (...methods: string[]) =>
  Object.fromEntries(
    methods.map((method) => [
      method,
      vi.fn(async (...args: unknown[]) => ({ method, args })),
    ]),
  );

const changes = {
  ports: [],
  env: { set: { PASSWORD: 'hunter2' }, remove: [] },
};
const edit = { containerId: 'db', changes, acceptNewImage: false };
const copy = { name: 'db-2', start: false, changes, acceptNewImage: false };

const fromConsole = { [requestSourceHeader]: requestSources.console };
const fromToken = { [requestSourceHeader]: requestSources.token };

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
    listPlatformContainers: vi.fn(async () => []),
    ordinaryContainer: vi.fn(async (id: string) => id),
    detachableContainer: vi.fn(async (id: string) => id),
    getPlatformContainerDetails: vi.fn(async (id: string) => ({
      container: { id, names: [id] },
      inspect: { Config: { Image: 'postgres:17' }, HostConfig: {} },
    })),
    stopPlatformContainer: vi.fn(admitted('stop')),
    removePlatformContainer: vi.fn(admitted('remove')),
  };
  const containerQueries = {
    ...localPort('getContainerSummary'),
    listContainers: vi.fn(async () => []),
    getContainer: vi.fn(async (id: string) => ({
      container: { id, names: [id] },
    })),
  };
  const images = {
    ...localPort('removePlatformImage'),
    listPlatformImages: vi.fn(async () => []),
  };
  const localImage = { id: 'sha256:local', repoTags: [], repoDigests: [] };
  const imageQueries = {
    listImages: vi.fn(async () => [localImage]),
    getImage: vi.fn(async () => ({ image: localImage })),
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
  const android = {
    applyPlatformContainerChange: vi.fn(
      (_deviceId: string, _containerId: string, change: () => Promise<void>) =>
        change(),
    ),
  };
  /** What belongs to Rebroid is for the service that answers this. */
  const ordinary = {
    container: vi.fn(async ({ id }: { id: string }) => id),
    network: vi.fn(async ({ id }: { id: string }) => id),
    unusedNetwork: vi.fn(async ({ id }: { id: string }) => id),
    unusedVolume: vi.fn(async ({ id }: { id: string }) => id),
    unusedImage: vi.fn(async ({ id }: { id: string }) => id),
    assertMounts: vi.fn(async () => {}),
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
      DockerHostResourcesService,
      HostEnginesService,
      OwnDockerHostService,
      DockerContainerUpdateService,
      DockerImageUpdateService,
      ImageRegistryService,
      { provide: JOB_LOG, useValue: jobLogRecorder().log },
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
      { provide: DOCKER_ORDINARY_RESOURCES, useValue: ordinary },
      { provide: AndroidAppsFacadeService, useValue: android },
      {
        provide: DOCKER_CONTAINER_ACCESS,
        useValue: { markOwnServices: async (rows: unknown) => rows },
      },
      { provide: DOCKER_PLATFORM_CONTAINERS, useValue: containers },
      { provide: DOCKER_PLATFORM_IMAGES, useValue: images },
      { provide: DOCKER_PLATFORM_NETWORKS, useValue: networks },
      {
        provide: DOCKER_VOLUME_SIZES,
        useValue: {
          of: (hostId: string) => (hostId === 'local' ? sizes : far.sizes),
        },
      },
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
    headers: Record<string, string> = fromConsole,
  ) => {
    const { statusCode, body } = await app.inject({
      method,
      headers,
      url: `/platform/docker/${path}`,
      ...(path.endsWith('/rename') && { payload: { name: 'shop' } }),
      ...((path.endsWith('/container-updates') ||
        path.endsWith('/networks/empty/containers')) && {
        payload: { containerId: 'db' },
      }),
      ...(path.endsWith('/container-edits') && { payload: edit }),
      ...(path.endsWith('/copies') && { payload: copy }),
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
  ].flatMap((port) => Object.values(port) as Mock[]);
  const localCalls = () =>
    localMocks.reduce((count, mock) => count + mock.mock.calls.length, 0);
  return { app, far, android, ordinary, send, localCalls };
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
  ['POST', 'volumes/sizes/refresh'],
  ['POST', 'volumes/sizes/cancel'],
] as const;

/** Every one that changes a resource. */
const changing = shared.filter(
  ([method, path]) =>
    method !== 'GET' &&
    !path.endsWith('/check') &&
    !path.startsWith('volumes/sizes/'),
);

describe('the routes of Docker resources by host', () => {
  let routes: Awaited<ReturnType<typeof openRoutes>>;

  beforeEach(async () => {
    routes = await openRoutes();
  });

  afterEach(() => routes.app.close());

  it.each(shared)('answers %s %s for the local host', async (method, path) => {
    const { send, far, localCalls } = routes;
    const { statusCode } = await send(method, `hosts/local/${path}`);
    expect(statusCode).toBeLessThan(300);
    expect(localCalls()).toBeGreaterThan(0);
    expect(far.engine.calls).toEqual([]);
  });

  it.each(
    ['local', farHostId].flatMap((hostId) =>
      changing.map(([method, path]) => [method, hostId, path] as const),
    ),
  )(
    "lets an API token %s on %s only what is not Rebroid's: %s",
    async (method, hostId, path) => {
      const { send, far, localCalls, ordinary } = routes;
      for (const check of Object.values(ordinary))
        check.mockRejectedValue(
          new RequestRejectedError('conflict', 'This belongs to Rebroid.'),
        );
      const url = `hosts/${hostId}/${path}`;
      // Without a word about its source it counts as one of a token.
      for (const headers of [fromToken, {}]) {
        const { statusCode, body } = await send(method, url, headers);
        expect(statusCode).toBe(409);
        expect(body).toMatchObject({ message: 'This belongs to Rebroid.' });
      }
      expect(localCalls()).toBe(0);
      expect(far.engine.calls).toEqual([]);
    },
  );

  it('changes for an API token what was checked, and not what it named', async () => {
    const { send, ordinary, far } = routes;
    ordinary.container.mockResolvedValue('db');
    const path = `hosts/${farHostId}/containers/renamed-meanwhile/kill`;
    await expect(send('POST', path, fromToken)).resolves.toMatchObject({
      statusCode: 201,
    });
    expect(far.engine.calls).toEqual([
      { method: 'containers.kill', args: [{ hostId: farHostId, id: 'db' }] },
    ]);
  });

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

  it('answers why a container could not be connected', async () => {
    const { app, far } = routes;
    const message = '172.20.0.9 is the gateway of lab.';
    far.engine.fail('networks.connect', new EngineError('refused', message));
    const answer = await app.inject({
      method: 'POST',
      url: `/platform/docker/hosts/${farHostId}/networks/empty/containers`,
      headers: fromConsole,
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
        headers: fromConsole,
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
});

describeFeatureGuardSweep('Docker host feature guard', [
  ['Docker hosts', DockerHostsController, 'feature.docker', null],
]);
