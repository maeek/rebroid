import { describe, it, expect } from 'vitest';
import {
  containerCopySchema,
  containerSettingsSchema,
  dockerContainerDetailsSchema,
  dockerContainerSummarySchema,
  dockerImageDetailsSchema,
  dockerListedContainerSchema,
  dockerInventoryImageSchema,
  dockerNetworkDetailsSchema,
  dockerNetworkSchema,
  dockerVolumeDetailsSchema,
  dockerVolumeSchema,
} from '@rebroid/core/contracts/docker';
import { EngineError } from '@rebroid/engine-adapter/contracts';
import { fakeId, guardedRefusal } from '@rebroid/engine-adapter/testing';
import { z } from 'zod';
import { explainedChange } from '../../docker/contracts/docker-hosts.port';
import { agentDockerHost } from './agent-docker-host';
import type { DockerHostResources } from './docker-host-resources';
import {
  farHostId,
  localDeviceId,
  openRemoteHost,
} from './testing/remote-host';

const setup = () => {
  const world = openRemoteHost();
  return {
    ...world,
    host: agentDockerHost(world.hosts, farHostId),
  };
};

/** The answer has the shape of the API, with nothing that a reader would drop. */
const expectShape = (schema: z.ZodType, value: unknown) =>
  expect(schema.parse(value)).toEqual(value);

/** What a registry said is added after the list was read. */
const listedImageSchema = dockerInventoryImageSchema.omit({
  update: true,
  updateReference: true,
  updateCheckedAt: true,
});

const anywhere = { ipv4Address: null, ipv6Address: null, aliases: [] };

const lost =
  'The host did not answer, so the change may have been made. Refresh to see the current state.';

describe('what a host behind an agent shows', () => {
  it('lists containers as labelled, without the machine a label names', async () => {
    const { host } = setup();
    const containers = await host.containers.list();
    expectShape(z.array(dockerListedContainerSchema), containers);
    expect(containers.map(({ names }) => names[0])).toEqual([
      'db',
      'web',
      'machine',
      'guarded',
      'device',
    ]);
    expect(containers.find(({ names }) => names[0] === 'db')).toMatchObject({
      managed: false,
      orphaned: false,
      applicationId: null,
    });
    expect(containers.find(({ names }) => names[0] === 'device')).toMatchObject(
      {
        managed: true,
        orphaned: false,
        applicationId: null,
        component: 'runtime',
      },
    );
  });

  it('joins a container with the image and networks of its own host', async () => {
    const { host } = setup();
    const details = await host.containers.get('db');
    expectShape(dockerContainerDetailsSchema, details);
    expect(details).toMatchObject({
      container: { id: fakeId('db'), networks: ['lab'], applicationId: null },
      inspect: { Id: fakeId('db') },
      relatedImage: {
        repoTags: ['postgres:17'],
        runtimeMetadata: null,
        runtimeMetadataSource: null,
      },
      relatedNetworks: [{ name: 'lab' }],
    });
    const web = await host.containers.get('web');
    expect(web).toMatchObject({ relatedImage: null, relatedNetworks: [] });
  });

  it('reads the summary of a container', async () => {
    const { host } = setup();
    const summary = await host.containers.summary('device');
    expectShape(dockerContainerSummarySchema, summary);
    expect(summary).toMatchObject({
      container: { names: ['device'], managed: true, applicationId: null },
      startedAt: '2026-01-01T00:00:00.000Z',
    });
  });

  it('names no device and no Android of an image', async () => {
    const { host } = setup();
    const images = await host.images.list();
    expectShape(z.array(listedImageSchema), images);
    for (const image of images)
      expect(image).toMatchObject({
        applications: [],
        runtimeMetadata: null,
        runtimeMetadataSource: null,
      });
    const details = await host.images.get('postgres:17');
    expectShape(
      dockerImageDetailsSchema.extend({ image: listedImageSchema }),
      details,
    );
    expect(details.relatedContainers).toEqual([
      expect.objectContaining({ names: ['db'], applicationId: null }),
    ]);
  });

  it('joins a network with the containers on it', async () => {
    const { host } = setup();
    const networks = await host.networks.list();
    expectShape(z.array(dockerNetworkSchema), networks);
    const details = await host.networks.get('lab');
    expectShape(dockerNetworkDetailsSchema, details);
    expect(
      details.relatedContainers.map(({ names, applicationId }) => [
        names[0],
        applicationId,
      ]),
    ).toEqual([
      ['db', null],
      ['guarded', null],
      ['device', null],
    ]);
  });

  it('has no sizes and no machines of volumes', async () => {
    const { host } = setup();
    const volumes = await host.volumes.list();
    expectShape(z.array(dockerVolumeSchema), volumes);
    expect(volumes.find(({ name }) => name === 'device-data')).toMatchObject({
      managed: true,
      orphaned: false,
      applicationId: null,
      size: {
        volumeName: 'device-data',
        bytes: null,
        measuredAt: null,
        state: 'unavailable',
        failure: null,
      },
    });
    const details = await host.volumes.get('device-data');
    expectShape(dockerVolumeDetailsSchema, details);
    expect(details.relatedContainers).toEqual([
      expect.objectContaining({ names: ['device'], applicationId: null }),
    ]);
  });

  describe('logs', () => {
    const tooLarge = new EngineError('too-large', 'Too much.');

    it('reads up to 1,000 lines and 2 MiB, 500 lines when nobody says', async () => {
      const { host, readRemoteLogs } = setup();
      const log = await host.containers.logs('db');
      expect(log).toEqual({
        source: 'container',
        collectedAt: expect.any(String),
        entries: [{ stream: 'stdout', timestamp: null, text: 'Ready.' }],
      });
      await host.containers.logs('db', 5_000, 60);
      expect(readRemoteLogs.mock.calls).toEqual([
        [
          { hostId: farHostId, id: 'db' },
          { tail: 500, sinceSeconds: null },
          2 * 1024 * 1024,
        ],
        [
          { hostId: farHostId, id: 'db' },
          { tail: 1_000, sinceSeconds: 60 },
          2 * 1024 * 1024,
        ],
      ]);
    });

    it('falls back to 20 lines once', async () => {
      const { host, readRemoteLogs } = setup();
      readRemoteLogs.mockRejectedValueOnce(tooLarge);
      await host.containers.logs('db', 100);
      expect(readRemoteLogs.mock.calls.map(([, { tail }]) => tail)).toEqual([
        100, 20,
      ]);

      readRemoteLogs.mockClear().mockRejectedValue(tooLarge);
      await expect(host.containers.logs('db', 100)).rejects.toMatchObject({
        rejection: 'too_large',
        message: 'Too much.',
      });
      expect(readRemoteLogs).toHaveBeenCalledTimes(2);
    });

    it('does not read again after another failure or for so few lines', async () => {
      const { host, readRemoteLogs } = setup();
      readRemoteLogs.mockRejectedValue(new EngineError('timeout'));
      await expect(host.containers.logs('db')).rejects.toMatchObject({
        rejection: 'unavailable',
      });
      readRemoteLogs.mockRejectedValue(tooLarge);
      await expect(host.containers.logs('db', 20)).rejects.toMatchObject({
        rejection: 'too_large',
      });
      expect(readRemoteLogs).toHaveBeenCalledTimes(2);
    });
  });

  it('says what went wrong with a read', async () => {
    const { host, hosts, engine } = setup();
    engine.fail(
      'containers.list',
      new EngineError('connection-lost', undefined, {
        cause: new Error('secret of the engine'),
      }),
    );
    await expect(host.containers.list()).rejects.toMatchObject({
      rejection: 'unavailable',
      message: 'The connection to the container engine was lost.',
    });
    await expect(host.containers.summary('gone')).rejects.toMatchObject({
      rejection: 'not_found',
    });
    await expect(
      agentDockerHost(hosts, 'unknown').images.list(),
    ).rejects.toMatchObject({
      rejection: 'not_found',
      message: 'There is no Docker host with this id.',
    });
  });
});

describe('what is changed on a host behind an agent', () => {
  it('changes the resources of the host and answers like the local one', async () => {
    const { host, state } = setup();
    await expect(host.containers.start('web')).resolves.toEqual({
      id: 'web',
      started: true,
    });
    await expect(host.containers.stop('web')).resolves.toEqual({
      id: 'web',
      stopped: true,
    });
    await expect(host.containers.remove('web', false)).resolves.toEqual({
      id: 'web',
      removed: true,
    });
    await expect(host.networks.detach('lab', 'db')).resolves.toEqual({
      networkId: fakeId('network lab'),
      containerId: fakeId('db'),
      detached: true,
    });
    await expect(host.networks.connect('lab', 'db', anywhere)).resolves.toEqual(
      {
        networkId: fakeId('network lab'),
        containerId: fakeId('db'),
        connected: true,
      },
    );
    await expect(host.networks.remove('empty')).resolves.toEqual({
      id: 'empty',
      removed: true,
    });
    await expect(host.images.remove('postgres:17', true)).resolves.toEqual({
      id: 'postgres:17',
      removed: true,
    });
    await expect(host.volumes.remove('old')).resolves.toEqual({
      id: 'old',
      removed: true,
    });
    expect(state.containers.map(({ Name }) => Name)).not.toContain('/web');
    expect(state.volumes.map(({ Name }) => Name)).not.toContain('old');
  });

  const changes = [
    [
      'containers.start',
      (host: DockerHostResources) => host.containers.start('web'),
    ],
    [
      'containers.stop',
      (host: DockerHostResources) => host.containers.stop('db'),
    ],
    [
      'containers.remove',
      (host: DockerHostResources) => host.containers.remove('db', true),
    ],
    [
      'images.remove',
      (host: DockerHostResources) => host.images.remove('nginx:1', false),
    ],
    [
      'networks.detach',
      (host: DockerHostResources) => host.networks.detach('lab', 'db'),
    ],
    [
      'networks.connect',
      (host: DockerHostResources) =>
        host.networks.connect('empty', 'db', anywhere),
    ],
    [
      'networks.remove',
      (host: DockerHostResources) => host.networks.remove('empty'),
    ],
    [
      'volumes.remove',
      (host: DockerHostResources) => host.volumes.remove('old'),
    ],
  ] as const;

  it.each(changes)(
    'sends %s once and says that it may have run when the answer is lost',
    async (method, change) => {
      for (const kind of ['connection-lost', 'timeout'] as const) {
        const { host, engine, callsOf } = setup();
        engine.fail(method, new EngineError(kind));
        await expect(change(host)).rejects.toMatchObject({
          rejection: 'unavailable',
          message: lost,
        });
        expect(callsOf(method)).toBe(1);
      }
    },
  );

  it('says that an agent is too old for a change', async () => {
    const { host, engine } = setup();
    engine.fail('networks.connect', new EngineError('unsupported'));
    await expect(
      host.networks.connect('empty', 'db', anywhere),
    ).rejects.toMatchObject({
      rejection: 'unavailable',
      message: 'The agent of this host is too old for this. Update it first.',
    });
  });

  it('passes on what refused a change, and what was never sent', async () => {
    const { host, engine } = setup();
    await expect(host.containers.stop('guarded')).rejects.toMatchObject({
      rejection: 'conflict',
      message: guardedRefusal,
    });
    engine.fail('containers.stop', new EngineError('unavailable'));
    await expect(host.containers.stop('db')).rejects.toMatchObject({
      rejection: 'unavailable',
      code: 'container_engine_unavailable',
      message: 'The container engine is unavailable.',
    });
  });

  it('knows no machine behind a container', async () => {
    const { host, engine } = setup();
    await host.containers.stop('device');
    expect(JSON.stringify(engine.calls)).not.toContain(localDeviceId);
  });

  describe('edits and copies', () => {
    const edit = {
      changes: { env: { set: { TZ: 'UTC' }, remove: [] } },
      acceptNewImage: false,
    };
    const copy = {
      changes: { ports: [] },
      acceptNewImage: false,
      name: 'db-2',
      start: true,
    };

    it('asks the agent, in the shapes of the contract', async () => {
      const { host, state } = setup();
      const settings = await host.containers.settings('db');
      expectShape(containerSettingsSchema, settings);
      expect(settings.values).toMatchObject({ name: 'db', env: [] });

      const copied = await host.containers.copy('db', copy);
      expectShape(containerCopySchema, copied);
      expect(state.container('db-2').Id).toBe(copied.id);

      await host.containers.startEdit('db', edit);
      expect(state.container('db').Id).not.toBe(fakeId('db'));
      expect(state.container('db').Config.Env).toEqual(['TZ=UTC']);
    });

    it('shows why something was refused', async () => {
      const { host } = setup();
      await expect(
        explainedChange(host.containers.copy('db', { ...copy, name: 'web' })),
      ).rejects.toMatchObject({
        code: 'docker_change_failed',
        message: 'Another container already has this name.',
      });
    });

    it('says that a lost change may have been made, and sends it once', async () => {
      const { host, engine, callsOf } = setup();
      for (const [method, change] of [
        ['containers.startEdit', () => host.containers.startEdit('db', edit)],
        ['containers.copy', () => host.containers.copy('db', copy)],
        ['containers.startUpdate', () => host.containers.startUpdate('db')],
      ] as const) {
        engine.fail(method, new EngineError('connection-lost'));
        await expect(change()).rejects.toMatchObject({
          rejection: 'unavailable',
          message: lost,
        });
        expect(callsOf(method)).toBe(1);
      }
    });

    it('knows no host that was removed', async () => {
      const { hosts } = setup();
      await expect(
        agentDockerHost(hosts, 'unknown').containers.settings('db'),
      ).rejects.toMatchObject({ rejection: 'not_found' });
    });
  });
});
