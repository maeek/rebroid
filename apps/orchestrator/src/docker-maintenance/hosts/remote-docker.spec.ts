import {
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
import { RemoteDockerCommandService } from './remote-docker-command.service';
import { RemoteDockerQueryService } from './remote-docker-query.service';
import {
  farHostId,
  localDeviceId,
  openRemoteHost,
} from './testing/remote-host';

const setup = () => {
  const world = openRemoteHost();
  return {
    ...world,
    queries: new RemoteDockerQueryService(world.hosts),
    commands: new RemoteDockerCommandService(world.hosts),
  };
};

/** The answer has the shape of the API, with nothing that a reader would drop. */
const expectShape = (schema: z.ZodType, value: unknown) =>
  expect(schema.parse(value)).toEqual(value);

const readDetailsSchema = dockerContainerDetailsSchema.omit({
  automaticUpdate: true,
});

/** What a registry said is added after the list was read. */
const listedImageSchema = dockerInventoryImageSchema.omit({
  update: true,
  updateReference: true,
  updateCheckedAt: true,
});

const anywhere = { ipv4Address: null, ipv6Address: null, aliases: [] };

const lost =
  'The host did not answer, so the change may have been made. Refresh to see the current state.';

describe(RemoteDockerQueryService.name, () => {
  it('lists containers as labelled, without the machine a label names', async () => {
    const { queries } = setup();
    const containers = await queries.listContainers(farHostId);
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
    const { queries } = setup();
    const details = await queries.getContainer(farHostId, 'db');
    expectShape(readDetailsSchema, details);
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
    const web = await queries.getContainer(farHostId, 'web');
    expect(web).toMatchObject({ relatedImage: null, relatedNetworks: [] });
  });

  it('reads the summary of a container', async () => {
    const { queries } = setup();
    const summary = await queries.getContainerSummary(farHostId, 'device');
    expectShape(dockerContainerSummarySchema, summary);
    expect(summary).toMatchObject({
      container: { names: ['device'], managed: true, applicationId: null },
      startedAt: '2026-01-01T00:00:00.000Z',
    });
  });

  it('names no device and no Android of an image', async () => {
    const { queries } = setup();
    const images = await queries.listImages(farHostId);
    expectShape(z.array(listedImageSchema), images);
    for (const image of images)
      expect(image).toMatchObject({
        applications: [],
        runtimeMetadata: null,
        runtimeMetadataSource: null,
      });
    const details = await queries.getImage(farHostId, 'postgres:17');
    expectShape(
      dockerImageDetailsSchema.extend({ image: listedImageSchema }),
      details,
    );
    expect(details.relatedContainers).toEqual([
      expect.objectContaining({ names: ['db'], applicationId: null }),
    ]);
  });

  it('joins a network with the containers on it', async () => {
    const { queries } = setup();
    const networks = await queries.listNetworks(farHostId);
    expectShape(z.array(dockerNetworkSchema), networks);
    const details = await queries.getNetwork(farHostId, 'lab');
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
    const { queries } = setup();
    const volumes = await queries.listVolumes(farHostId);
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
    const details = await queries.getVolume(farHostId, 'device-data');
    expectShape(dockerVolumeDetailsSchema, details);
    expect(details.relatedContainers).toEqual([
      expect.objectContaining({ names: ['device'], applicationId: null }),
    ]);
  });

  describe('logs', () => {
    const tooLarge = new EngineError('too-large', 'Too much.');

    it('reads up to 1,000 lines and 2 MiB, 500 lines when nobody says', async () => {
      const { queries, readRemoteLogs } = setup();
      const log = await queries.getContainerLogs(farHostId, 'db');
      expect(log).toEqual({
        source: 'container',
        collectedAt: expect.any(String),
        entries: [{ stream: 'stdout', timestamp: null, text: 'Ready.' }],
      });
      await queries.getContainerLogs(farHostId, 'db', 5_000, 60);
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
      const { queries, readRemoteLogs } = setup();
      readRemoteLogs.mockRejectedValueOnce(tooLarge);
      await queries.getContainerLogs(farHostId, 'db', 100);
      expect(readRemoteLogs.mock.calls.map(([, { tail }]) => tail)).toEqual([
        100, 20,
      ]);

      readRemoteLogs.mockClear().mockRejectedValue(tooLarge);
      await expect(
        queries.getContainerLogs(farHostId, 'db', 100),
      ).rejects.toMatchObject({ rejection: 'too_large', message: 'Too much.' });
      expect(readRemoteLogs).toHaveBeenCalledTimes(2);
    });

    it('does not read again after another failure or for so few lines', async () => {
      const { queries, readRemoteLogs } = setup();
      readRemoteLogs.mockRejectedValue(new EngineError('timeout'));
      await expect(
        queries.getContainerLogs(farHostId, 'db'),
      ).rejects.toMatchObject({ rejection: 'unavailable' });
      readRemoteLogs.mockRejectedValue(tooLarge);
      await expect(
        queries.getContainerLogs(farHostId, 'db', 20),
      ).rejects.toMatchObject({ rejection: 'too_large' });
      expect(readRemoteLogs).toHaveBeenCalledTimes(2);
    });
  });

  it('says what went wrong with a read', async () => {
    const { queries, engine } = setup();
    engine.fail(
      'containers.list',
      new EngineError('connection-lost', undefined, {
        cause: new Error('secret of the engine'),
      }),
    );
    await expect(queries.listContainers(farHostId)).rejects.toMatchObject({
      rejection: 'unavailable',
      message: 'The connection to the container engine was lost.',
    });
    await expect(
      queries.getContainerSummary(farHostId, 'gone'),
    ).rejects.toMatchObject({ rejection: 'not_found' });
    await expect(queries.listImages('unknown')).rejects.toMatchObject({
      rejection: 'not_found',
      message: 'There is no Docker host with this id.',
    });
  });
});

describe(RemoteDockerCommandService.name, () => {
  it('changes the resources of the host and answers like the local one', async () => {
    const { commands, state } = setup();
    await expect(commands.startContainer(farHostId, 'web')).resolves.toEqual({
      id: 'web',
      started: true,
    });
    await expect(commands.stopContainer(farHostId, 'web')).resolves.toEqual({
      id: 'web',
      stopped: true,
    });
    await expect(
      commands.removeContainer(farHostId, 'web', false),
    ).resolves.toEqual({ id: 'web', removed: true });
    await expect(
      commands.detachContainer(farHostId, 'lab', 'db'),
    ).resolves.toEqual({
      networkId: fakeId('network lab'),
      containerId: fakeId('db'),
      detached: true,
    });
    await expect(
      commands.connectContainer(farHostId, 'lab', 'db', anywhere),
    ).resolves.toEqual({
      networkId: fakeId('network lab'),
      containerId: fakeId('db'),
      connected: true,
    });
    await expect(commands.removeNetwork(farHostId, 'empty')).resolves.toEqual({
      id: 'empty',
      removed: true,
    });
    await expect(
      commands.removeImage(farHostId, 'postgres:17', true),
    ).resolves.toEqual({ id: 'postgres:17', removed: true });
    await expect(commands.removeVolume(farHostId, 'old')).resolves.toEqual({
      id: 'old',
      removed: true,
    });
    expect(state.containers.map(({ Name }) => Name)).not.toContain('/web');
    expect(state.volumes.map(({ Name }) => Name)).not.toContain('old');
  });

  const changes = [
    [
      'containers.start',
      (commands: RemoteDockerCommandService) =>
        commands.startContainer(farHostId, 'web'),
    ],
    [
      'containers.stop',
      (commands: RemoteDockerCommandService) =>
        commands.stopContainer(farHostId, 'db'),
    ],
    [
      'containers.remove',
      (commands: RemoteDockerCommandService) =>
        commands.removeContainer(farHostId, 'db', true),
    ],
    [
      'images.remove',
      (commands: RemoteDockerCommandService) =>
        commands.removeImage(farHostId, 'nginx:1', false),
    ],
    [
      'networks.detach',
      (commands: RemoteDockerCommandService) =>
        commands.detachContainer(farHostId, 'lab', 'db'),
    ],
    [
      'networks.connect',
      (commands: RemoteDockerCommandService) =>
        commands.connectContainer(farHostId, 'empty', 'db', anywhere),
    ],
    [
      'networks.remove',
      (commands: RemoteDockerCommandService) =>
        commands.removeNetwork(farHostId, 'empty'),
    ],
    [
      'volumes.remove',
      (commands: RemoteDockerCommandService) =>
        commands.removeVolume(farHostId, 'old'),
    ],
  ] as const;

  it.each(changes)(
    'sends %s once and says that it may have run when the answer is lost',
    async (method, change) => {
      for (const kind of ['connection-lost', 'timeout'] as const) {
        const { commands, engine, callsOf } = setup();
        engine.fail(method, new EngineError(kind));
        await expect(change(commands)).rejects.toMatchObject({
          rejection: 'unavailable',
          message: lost,
        });
        expect(callsOf(method)).toBe(1);
      }
    },
  );

  it('says that an agent is too old for a change', async () => {
    const { commands, engine } = setup();
    engine.fail('networks.connect', new EngineError('unsupported'));
    await expect(
      commands.connectContainer(farHostId, 'empty', 'db', anywhere),
    ).rejects.toMatchObject({
      rejection: 'unavailable',
      message: 'The agent of this host is too old for this. Update it first.',
    });
  });

  it('passes on what refused a change, and what was never sent', async () => {
    const { commands, engine } = setup();
    await expect(
      commands.stopContainer(farHostId, 'guarded'),
    ).rejects.toMatchObject({ rejection: 'conflict', message: guardedRefusal });
    engine.fail('containers.stop', new EngineError('unavailable'));
    await expect(commands.stopContainer(farHostId, 'db')).rejects.toMatchObject(
      {
        rejection: 'unavailable',
        code: 'container_engine_unavailable',
        message: 'The container engine is unavailable.',
      },
    );
  });

  it('knows no machine behind a container', async () => {
    const { commands, engine } = setup();
    await commands.stopContainer(farHostId, 'device');
    expect(JSON.stringify(engine.calls)).not.toContain(localDeviceId);
  });
});
