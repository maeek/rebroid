import {
  describe,
  it,
  expect,
  beforeEach,
  vi,
  type MockInstance,
} from 'vitest';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { DockerCleanUpSettings } from '@rebroid/core/contracts/docker-clean-up';
import { defaultDockerCleanUpSettings as defaults } from '@rebroid/core/contracts/docker-values';
import type { DockerRebroidIdentityService } from '../../containers/services/docker-rebroid-identity.service';
import type { ManagedRuntimeOwner } from '../../contracts/managed-runtimes.port';
import type { DockerEngineService } from '../../engine/services/docker-engine.service';
import type { RebroidIdentity } from '../../utils/protected-container';
import { DockerPlatformPruneService } from './docker-platform-prune.service';

const rebroid: RebroidIdentity = {
  container: {
    id: 'a'.repeat(64),
    hostname: 'a'.repeat(12),
    composeProject: 'home-rebroid',
    volumes: [],
    sources: [],
  },
  displaySidecar: { name: 'rebroid-display-sidecar' },
};
const compose = (project: string) => ({
  'com.docker.compose.project': project,
});
const managed = { 'com.rebroid.managed': 'true' };
const volumeName = (digit: string) => digit.repeat(64);
const daysAgo = (days: number) =>
  new Date(Date.now() - days * 86_400_000).toISOString();
const refusal = (statusCode: number) =>
  Object.assign(new Error(`status ${statusCode}`), { statusCode });

interface Item {
  id: string;
  labels?: Record<string, string> | null;
  /** What the engine says to a removal. */
  refuses?: Error;
}
interface World {
  containers?: (Item & {
    state?: string;
    image?: string;
    createdFrom?: string;
    network?: string;
    networks?: string[];
    imageId?: string;
    volumes?: string[];
    stoppedDays?: number;
  })[];
  networks?: (Item & {
    ingress?: boolean;
    configOnly?: boolean;
    createdDays?: number;
  })[];
  images?: (Item & {
    digests?: string[];
    tags?: string[];
    pulledDays?: number;
    size?: number;
  })[];
  volumes?: Item[];
  /** Null for an engine without BuildKit. */
  buildCache?: { InUse?: boolean; Size: number; LastUsedAt: string }[] | null;
  settings?: Partial<DockerCleanUpSettings>;
  identity?: RebroidIdentity | null;
  /** What each kind of machine says it starts from. */
  imagesInUse?: ManagedRuntimeOwner['imagesInUse'][];
}

function setup({
  containers = [],
  networks = [],
  images = [],
  volumes = [],
  buildCache = [],
  settings = {},
  identity = rebroid,
  imagesInUse = [],
}: World = {}) {
  const removed: string[] = [];
  const events: string[] = [];
  const remover = (items: Item[]) => (id: string) => ({
    remove: vi.fn(async (options?: unknown) => {
      expect(options).toBeUndefined();
      const item = items.find((candidate) => candidate.id === id);
      if (item?.refuses) throw item.refuses;
      removed.push(id);
    }),
  });
  const docker = {
    listContainers: vi.fn(async () =>
      containers.map(
        ({
          id,
          labels,
          state = 'exited',
          image = 'web:1',
          network = '',
          networks = [],
          imageId = '',
          volumes: mounts = [],
        }) => ({
          Id: id,
          Names: [`/${id}`],
          Labels: labels,
          State: state,
          Image: image,
          ImageID: imageId,
          HostConfig: { NetworkMode: network },
          NetworkSettings: {
            Networks: Object.fromEntries(networks.map((name) => [name, {}])),
          },
          Mounts: mounts.map((Name) => ({ Type: 'volume', Name })),
        }),
      ),
    ),
    getContainer: (id: string) => ({
      ...remover(containers)(id),
      inspect: async () => {
        const found = containers.find((container) => container.id === id);
        return {
          Config: { Image: found?.createdFrom ?? found?.image ?? 'web:1' },
          Created: daysAgo(400),
          State: { FinishedAt: daysAgo(found?.stoppedDays ?? 0) },
        };
      },
    }),
    listNetworks: vi.fn(async () =>
      networks.map(({ id, labels, ingress, configOnly, createdDays = 1 }) => ({
        Id: id,
        Name: id,
        Labels: labels,
        Ingress: ingress,
        ConfigOnly: configOnly,
        Created: daysAgo(createdDays),
      })),
    ),
    getNetwork: remover(networks),
    listVolumes: vi.fn(async () => ({
      Volumes: volumes.map(({ id, labels }) => ({ Name: id, Labels: labels })),
    })),
    getVolume: remover(volumes),
    listImages: vi.fn(async () =>
      images.map(({ id, labels, digests, tags, size = 10 }) => ({
        Id: id,
        Labels: labels,
        RepoDigests: digests,
        RepoTags: tags,
        Size: size,
        Created: Date.parse(daysAgo(400)) / 1_000,
      })),
    ),
    getImage: (id: string) => ({
      ...remover(images)(id),
      inspect: async () => ({
        Metadata: {
          LastTagTime: daysAgo(
            images.find((image) => image.id === id)?.pulledDays ?? 1,
          ),
        },
      }),
    }),
    modem: {
      dial: vi.fn(
        (
          { path }: { path: string },
          callback: (error: Error | null, answer?: unknown) => void,
        ) => {
          if (buildCache === null) return callback(refusal(404));
          callback(
            null,
            path.startsWith('/system/df')
              ? { BuildCache: buildCache }
              : { SpaceReclaimed: 512 },
          );
        },
      ),
    },
  };
  const engine = {
    docker,
    read: <T>(operation: () => Promise<T>) => operation(),
    async mutate<T>(operation: () => Promise<T>, label: string) {
      events.push(label);
      const result = await operation();
      events.push('done');
      return result;
    },
    longOperation: <T>(
      _name: string,
      _label: string,
      operation: (engineDocker: unknown) => Promise<T>,
    ) => operation(docker),
    errorMessage: (error: Error) => error.message,
  } as unknown as DockerEngineService;
  const prune = new DockerPlatformPruneService(
    engine,
    { read: async () => identity } as unknown as DockerRebroidIdentityService,
    new ConfigService({
      app: { displaySidecar: { image: 'registry.lan/screens:3' } },
    }),
    {
      current: () => ({ ...defaults, ...settings }),
      update: vi.fn(),
    },
    imagesInUse.map((needs, index) => ({
      kind: `kind-${index}`,
      findExistingIds: async () => new Set<string>(),
      imagesInUse: needs,
    })),
  );
  return { docker, events, removed, prune };
}

let warn: MockInstance;
beforeEach(() => {
  warn = vi.spyOn(Logger.prototype, 'warn').mockReturnValue();
});

describe('containers', () => {
  it('removes stopped ones and keeps those of Rebroid', async () => {
    const { prune, removed } = setup({
      containers: [
        { id: 'web', labels: compose('shop') },
        { id: 'fresh', state: 'created', labels: null },
        { id: 'broken', state: 'dead' },
        { id: 'running', state: 'running' },
        { id: 'paused', state: 'paused' },
        { id: 'restarting', state: 'restarting' },
        { id: 'device', labels: managed },
        { id: 'job', labels: { 'com.rebroid.test': 'x' } },
        { id: 'proxy', labels: compose('home-rebroid') },
        { id: 'ocr', image: 'ghcr.io/maeek/rebroid/ocr-sidecar:0.7.0' },
        { id: 'rebroid-display-sidecar' },
      ],
    });
    await expect(prune.pruneContainers()).resolves.toEqual([
      'web',
      'fresh',
      'broken',
    ]);
    expect(removed).toEqual(['web', 'fresh', 'broken']);
  });

  it('knows a service whose image name went to a newer image', async () => {
    const { prune, removed } = setup({
      containers: [
        {
          id: 'agent',
          image: `sha256:${'b'.repeat(64)}`,
          createdFrom: 'ghcr.io/maeek/rebroid/host-agent:latest',
        },
      ],
    });
    await prune.pruneContainers();
    expect(removed).toEqual([]);
  });

  it('removes one whose network came from a container that is gone', async () => {
    const { prune, removed } = setup({
      containers: [{ id: 'joined', network: 'container:gone' }],
    });
    await prune.pruneContainers();
    expect(removed).toEqual(['joined']);
  });

  it('keeps what an update left when it could not end', async () => {
    const { prune, removed } = setup({
      containers: [
        { id: 'db-before-0a1b2c3d' },
        { id: 'db', state: 'created' },
        { id: 'shop-update-0a1b2c3d' },
        { id: 'web' },
      ],
    });
    await prune.pruneContainers();
    expect(removed).toEqual(['web']);
  });

  it('goes on after a refusal, and logs only the unexpected', async () => {
    const { prune } = setup({
      containers: [
        { id: 'gone', refuses: refusal(404) },
        { id: 'started', refuses: refusal(409) },
        { id: 'stuck', refuses: refusal(500) },
        { id: 'web' },
      ],
    });
    await expect(prune.pruneContainers()).resolves.toEqual(['web']);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('stuck'));
  });

  it('fails when the engine goes away', async () => {
    const error = new Error('socket hang up');
    const { prune, removed } = setup({
      containers: [{ id: 'lost', refuses: error }, { id: 'web' }],
    });
    await expect(prune.pruneContainers()).rejects.toBe(error);
    expect(removed).toEqual([]);
  });
});

it('removes unused networks and keeps those of Rebroid and of the engine', async () => {
  const { prune } = setup({
    networks: [
      { id: 'bridge' },
      { id: 'host' },
      { id: 'none' },
      { id: 'ingress', ingress: true },
      { id: 'template', configOnly: true },
      { id: 'device', labels: managed },
      { id: 'rebroid-platform', labels: compose('home-rebroid') },
      { id: 'busy', refuses: refusal(403) },
      { id: 'shop', labels: compose('shop') },
      { id: 'plain', labels: null },
    ],
  });
  await expect(prune.pruneNetworks()).resolves.toEqual(['shop', 'plain']);
  expect(warn).not.toHaveBeenCalled();
});

it('removes unused unnamed volumes and keeps named ones and those of Rebroid', async () => {
  const { docker, prune } = setup({
    volumes: [
      { id: volumeName('1'), labels: null },
      { id: volumeName('2'), labels: { 'com.docker.volume.anonymous': '' } },
      { id: volumeName('3'), labels: managed },
      { id: volumeName('4'), labels: compose('home-rebroid') },
      { id: volumeName('5'), refuses: refusal(409) },
      { id: 'postgres-data', labels: null },
      { id: 'home-rebroid_backups', labels: compose('home-rebroid') },
    ],
  });
  await expect(prune.pruneVolumes()).resolves.toEqual([
    volumeName('1'),
    volumeName('2'),
  ]);
  expect(docker.listVolumes).toHaveBeenCalledWith(
    expect.objectContaining({ filters: { dangling: ['true'] } }),
  );
});

describe('images', () => {
  const digest = (character: string) => `sha256:${character.repeat(64)}`;

  it('removes dangling ones and keeps those that Rebroid built', async () => {
    const { docker, prune } = setup({
      images: [
        { id: 'layer', labels: null },
        { id: 'replaced', digests: [`postgres@${digest('1')}`] },
        { id: 'device', labels: managed },
        { id: 'busy', refuses: refusal(409) },
      ],
    });
    await expect(prune.pruneImages()).resolves.toEqual(['layer', 'replaced']);
    expect(docker.listImages).toHaveBeenCalledWith(
      expect.objectContaining({ filters: { dangling: ['true'] } }),
    );
    expect(warn).not.toHaveBeenCalled();
  });

  it('keeps those that a stopped machine starts from again', async () => {
    const { prune, removed } = setup({
      images: [
        { id: 'needed', digests: [`linuxserver/firefox@${digest('1')}`] },
        { id: 'old', digests: [`linuxserver/firefox@${digest('2')}`] },
      ],
      imagesInUse: [undefined, async () => new Set([digest('1')])],
    });
    await prune.pruneImages();
    expect(removed).toEqual(['old']);
  });

  it('keeps one that a stopped machine names by its id', async () => {
    const { prune, removed } = setup({
      images: [{ id: digest('1') }, { id: digest('2') }],
      imagesInUse: [async () => new Set([digest('1')])],
    });
    await prune.pruneImages();
    expect(removed).toEqual([digest('2')]);
  });

  it('keeps one that was pulled a moment ago, because something may be about to start', async () => {
    const { prune } = setup({
      images: [{ id: 'new', pulledDays: 0 }, { id: 'old' }],
    });
    await expect(prune.pruneImages()).resolves.toEqual(['old']);
  });

  it('takes all unused ones only when an administrator chose so, and spares what machines and services need', async () => {
    const { docker, prune, removed } = setup({
      settings: { images: { include: true, scope: 'all', days: 0 } },
      containers: [{ id: 'web', imageId: 'nginx' }],
      images: [
        { id: 'nginx', tags: ['nginx:1'] },
        { id: 'redis', tags: ['redis:7'] },
        { id: 'phone', tags: ['docker.io/redroid/redroid:16'] },
        { id: 'screens', tags: ['registry.lan/screens:3'] },
        { id: 'app', tags: ['ghcr.io/maeek/rebroid/app:v0.6.0'] },
        { id: 'layer', tags: ['<none>:<none>'] },
      ],
      imagesInUse: [async () => new Set(['redroid/redroid:16'])],
    });
    await prune.pruneImages();
    expect(removed).toEqual(['redis', 'layer']);
    expect(docker.listImages).toHaveBeenCalledWith(
      expect.not.objectContaining({ filters: expect.anything() }),
    );
  });

  it('removes one with several names name by name', async () => {
    const { prune, removed } = setup({
      settings: { images: { include: true, scope: 'all', days: 0 } },
      images: [{ id: 'redis', tags: ['redis:7', 'cache:1'] }],
    });
    await expect(prune.pruneImages()).resolves.toEqual(['redis']);
    expect(removed).toEqual(['redis:7', 'cache:1']);
  });

  it('removes nothing when it is not known what is needed', async () => {
    const error = new Error('database is locked');
    const { prune, removed } = setup({
      images: [{ id: 'layer' }],
      imagesInUse: [async () => Promise.reject(error)],
    });
    await expect(prune.pruneImages()).rejects.toBe(error);
    expect(removed).toEqual([]);
  });
});

it('removes nothing while Rebroid cannot find its own container', async () => {
  const { docker, prune, removed } = setup({
    containers: [{ id: 'web' }],
    networks: [{ id: 'shop' }],
    volumes: [{ id: volumeName('1') }],
    identity: null,
  });
  await expect(prune.pruneContainers()).rejects.toThrow('its own container');
  await expect(prune.pruneNetworks()).rejects.toThrow('its own container');
  await expect(prune.pruneVolumes()).rejects.toThrow('its own container');
  await expect(prune.pruneAll()).rejects.toThrow('its own container');
  await expect(prune.preview()).rejects.toThrow('its own container');
  expect(removed).toEqual([]);
  expect(docker.listImages).not.toHaveBeenCalled();
});

it('still knows labelled resources when Rebroid runs outside a container', async () => {
  const { prune } = setup({
    networks: [{ id: 'device', labels: managed }, { id: 'shop' }],
    identity: { ...rebroid, container: null },
  });
  await expect(prune.pruneNetworks()).resolves.toEqual(['shop']);
});

describe('Docker full cleanup', () => {
  it('prunes in order and counts each kind', async () => {
    const { events, prune } = setup({
      settings: { volumes: { include: true } },
      containers: [{ id: 'c' }],
      networks: [{ id: 'n' }],
      images: [{ id: 'i' }],
      volumes: [{ id: volumeName('1') }],
    });

    await expect(prune.pruneAll()).resolves.toEqual({
      containers: 1,
      networks: 1,
      images: 1,
      volumes: 1,
      buildCacheBytes: null,
    });
    expect(events).toEqual([
      'Prune Docker containers',
      'done',
      'Prune Docker networks',
      'done',
      'Prune Docker images',
      'done',
      'Prune Docker volumes',
      'done',
    ]);
  });

  it('stops before pruning images and volumes when network cleanup fails', async () => {
    const { docker, prune } = setup();
    const error = new Error('network list failed');
    docker.listNetworks.mockRejectedValue(error);

    await expect(prune.pruneAll()).rejects.toBe(error);
    expect(docker.listImages).not.toHaveBeenCalled();
    expect(docker.listVolumes).not.toHaveBeenCalled();
  });
});

it('takes only what is old enough', async () => {
  const { prune } = setup({
    settings: {
      containers: { include: true, days: 7 },
      networks: { include: true, days: 7 },
      images: { include: true, scope: 'untagged', days: 7 },
    },
    containers: [
      { id: 'today' },
      { id: 'sixth', stoppedDays: 6 },
      { id: 'eighth', stoppedDays: 8 },
    ],
    networks: [{ id: 'young' }, { id: 'aged', createdDays: 8 }],
    images: [{ id: 'recent' }, { id: 'stale', pulledDays: 8 }],
  });
  await expect(prune.pruneContainers()).resolves.toEqual(['eighth']);
  await expect(prune.pruneNetworks()).resolves.toEqual(['aged']);
  await expect(prune.pruneImages()).resolves.toEqual(['stale']);
});

it('keeps the network of a stopped container that stays', async () => {
  const { prune } = setup({
    containers: [{ id: 'db', networks: ['shop'] }],
    networks: [{ id: 'shop' }, { id: 'lonely' }],
  });
  await expect(prune.pruneNetworks()).resolves.toEqual(['lonely']);
});

describe('a full clean-up', () => {
  const everything: DockerCleanUpSettings = {
    containers: { include: true, days: 7 },
    networks: { include: true, days: 0 },
    images: { include: true, scope: 'all', days: 0 },
    volumes: { include: true },
    buildCache: { include: true, days: 7 },
  };
  const world: World = {
    settings: everything,
    containers: [
      {
        id: 'going',
        stoppedDays: 8,
        networks: ['old-net'],
        imageId: 'old-image',
        volumes: [volumeName('1')],
      },
      {
        id: 'staying',
        networks: ['net'],
        imageId: 'image',
        volumes: [volumeName('2')],
      },
    ],
    networks: [{ id: 'old-net' }, { id: 'net' }],
    images: [
      { id: 'old-image', tags: ['old:1'], size: 70 },
      { id: 'image', tags: ['new:1'] },
    ],
    volumes: [{ id: volumeName('1') }],
    buildCache: [
      { Size: 5, LastUsedAt: daysAgo(8) },
      { Size: 6, LastUsedAt: daysAgo(8), InUse: true },
      { Size: 7, LastUsedAt: daysAgo(1) },
    ],
  };

  it('says before what it would remove, with what becomes unused on the way', async () => {
    const { prune, removed } = setup(world);
    const preview = await prune.preview();
    expect(preview).toMatchObject({
      containers: [{ id: 'going', name: 'going' }],
      networks: [{ id: 'old-net' }],
      images: [{ id: 'old-image', name: 'old:1', sizeBytes: 70 }],
      volumes: [{ id: volumeName('1') }],
      buildCache: { count: 1, sizeBytes: 5 },
    });
    expect(removed).toEqual([]);
  });

  it('removes only what was confirmed, in the order that frees the rest', async () => {
    const { docker, prune, removed } = setup({
      ...world,
      containers: [],
      images: [
        { id: 'old-image', tags: ['old:1'] },
        { id: 'late', tags: ['late:1'] },
      ],
    });
    const heard = vi.fn();
    const item = vi.fn();
    await prune.pruneAll(
      {
        containers: [],
        networks: ['old-net'],
        images: ['old-image'],
        volumes: [volumeName('1')],
        buildCache: true,
      },
      { removed: heard, item },
    );
    expect(removed).toEqual(['old-net', 'old-image', volumeName('1')]);
    expect(heard).toHaveBeenLastCalledWith({
      containers: 0,
      networks: 1,
      images: 1,
      volumes: 1,
      buildCacheBytes: 512,
    });
    expect(item.mock.calls.map(([result]) => result)).toEqual([
      { kind: 'network', id: 'old-net', name: 'old-net', keptBecause: null },
      { kind: 'image', id: 'old-image', name: 'old:1', keptBecause: null },
      {
        kind: 'volume',
        id: volumeName('1'),
        name: volumeName('1'),
        keptBecause: null,
      },
    ]);
    const { path } = docker.modem.dial.mock.calls.at(-1)![0];
    expect(new URLSearchParams(path.split('?')[1]).get('filters')).toBe(
      '{"until":["168h"]}',
    );
  });

  it('keeps volumes and the build cache until an administrator includes them', async () => {
    const { docker, prune, removed } = setup({ ...world, settings: {} });
    await expect(prune.preview()).resolves.toMatchObject({
      volumes: [],
      buildCache: null,
    });
    await prune.pruneAll();
    expect(removed).not.toContain(volumeName('1'));
    expect(docker.modem.dial).not.toHaveBeenCalled();
  });

  it('goes without a build cache where the engine has none', async () => {
    const { prune } = setup({ ...world, buildCache: null });
    await expect(prune.preview()).resolves.toMatchObject({
      buildCache: { count: 0, sizeBytes: 0 },
    });
    await expect(prune.pruneBuildCache()).resolves.toBeNull();
  });
});
