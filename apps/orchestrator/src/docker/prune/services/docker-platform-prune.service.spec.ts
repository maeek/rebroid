import { Logger } from '@nestjs/common';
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
  })[];
  networks?: (Item & { ingress?: boolean; configOnly?: boolean })[];
  images?: (Item & { digests?: string[] })[];
  volumes?: Item[];
  identity?: RebroidIdentity | null;
  /** What each kind of machine says it starts from. */
  imagesInUse?: ManagedRuntimeOwner['imagesInUse'][];
}

function setup({
  containers = [],
  networks = [],
  images = [],
  volumes = [],
  identity = rebroid,
  imagesInUse = [],
}: World = {}) {
  const removed: string[] = [];
  const events: string[] = [];
  const remover = (items: Item[]) => (id: string) => ({
    remove: jest.fn(async (options?: unknown) => {
      expect(options).toBeUndefined();
      const item = items.find((candidate) => candidate.id === id);
      if (item?.refuses) throw item.refuses;
      removed.push(id);
    }),
  });
  const docker = {
    listContainers: jest.fn(async () =>
      containers.map(
        ({ id, labels, state = 'exited', image = 'web:1', network = '' }) => ({
          Id: id,
          Names: [`/${id}`],
          Labels: labels,
          State: state,
          Image: image,
          HostConfig: { NetworkMode: network },
        }),
      ),
    ),
    getContainer: (id: string) => ({
      ...remover(containers)(id),
      inspect: async () => {
        const found = containers.find((container) => container.id === id);
        return {
          Config: { Image: found?.createdFrom ?? found?.image ?? 'web:1' },
        };
      },
    }),
    listNetworks: jest.fn(async () =>
      networks.map(({ id, labels, ingress, configOnly }) => ({
        Id: id,
        Name: id,
        Labels: labels,
        Ingress: ingress,
        ConfigOnly: configOnly,
      })),
    ),
    getNetwork: remover(networks),
    listVolumes: jest.fn(async () => ({
      Volumes: volumes.map(({ id, labels }) => ({ Name: id, Labels: labels })),
    })),
    getVolume: remover(volumes),
    listImages: jest.fn(async () =>
      images.map(({ id, labels, digests }) => ({
        Id: id,
        Labels: labels,
        RepoDigests: digests,
      })),
    ),
    getImage: remover(images),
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
    errorMessage: (error: Error) => error.message,
  } as unknown as DockerEngineService;
  const prune = new DockerPlatformPruneService(
    engine,
    { read: async () => identity } as unknown as DockerRebroidIdentityService,
    imagesInUse.map((needs, index) => ({
      kind: `kind-${index}`,
      findExistingIds: async () => new Set<string>(),
      imagesInUse: needs,
    })),
  );
  return { docker, events, removed, prune };
}

let warn: jest.SpyInstance;
beforeEach(() => {
  warn = jest.spyOn(Logger.prototype, 'warn').mockReturnValue();
});
afterEach(() => jest.restoreAllMocks());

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
    await expect(prune.pruneContainers()).resolves.toEqual({
      ContainersDeleted: ['web', 'fresh', 'broken'],
    });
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
    await expect(prune.pruneContainers()).resolves.toEqual({
      ContainersDeleted: ['web'],
    });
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
  await expect(prune.pruneNetworks()).resolves.toEqual({
    NetworksDeleted: ['shop', 'plain'],
  });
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
  await expect(prune.pruneVolumes()).resolves.toEqual({
    VolumesDeleted: [volumeName('1'), volumeName('2')],
  });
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
    await expect(prune.pruneImages()).resolves.toEqual({
      ImagesDeleted: ['layer', 'replaced'],
    });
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
  expect(removed).toEqual([]);
  expect(docker.listImages).not.toHaveBeenCalled();
});

it('still knows labelled resources when Rebroid runs outside a container', async () => {
  const { prune } = setup({
    networks: [{ id: 'device', labels: managed }, { id: 'shop' }],
    identity: { ...rebroid, container: null },
  });
  await expect(prune.pruneNetworks()).resolves.toEqual({
    NetworksDeleted: ['shop'],
  });
});

describe('Docker full cleanup', () => {
  it('prunes in order and returns each result', async () => {
    const { events, prune } = setup({
      containers: [{ id: 'c' }],
      networks: [{ id: 'n' }],
      images: [{ id: 'i' }],
      volumes: [{ id: volumeName('1') }],
    });

    await expect(prune.pruneAll()).resolves.toEqual({
      containers: { ContainersDeleted: ['c'] },
      networks: { NetworksDeleted: ['n'] },
      images: { ImagesDeleted: ['i'] },
      volumes: { VolumesDeleted: [volumeName('1')] },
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
