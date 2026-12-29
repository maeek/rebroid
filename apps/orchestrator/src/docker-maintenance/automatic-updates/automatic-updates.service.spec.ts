import type { ContainerUpdate } from '@rebroid/core/contracts/docker';
import {
  EngineError,
  type PlatformContainer,
} from '@rebroid/engine-adapter/contracts';
import type { DataSource } from 'typeorm';
import { ConflictException, Logger } from '@nestjs/common';
import { errorBody } from '../../common/errors/error-body';
import { RequestRejectedError } from '../../common/errors/request-rejected.error';
import { openTestDatabase } from '../../database/testing/open-test-database';
import {
  engineRejection,
  type DockerHostsPort,
} from '../../docker/contracts/docker-hosts.port';
import type { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import type {
  DockerContainerUpdateService,
  NewestImage,
} from '../containers/services/docker-container-update.service';
import type { ContainerActivityService } from '../workflows/container-activity.service';
import type { ScheduledTaskActionContribution } from '../../scheduled-tasks/contracts/scheduled-task-actions.port';
import type { AutomaticUpdateSettingsService } from './automatic-update-settings.service';
import { AutomaticUpdatesRepository } from './automatic-updates.repository';
import { AutomaticUpdatesScheduledTaskAction } from './automatic-updates-scheduled-task-action';
import { AutomaticUpdatesService } from './automatic-updates.service';
import { ContainerAutomaticUpdate } from './container-automatic-update.entity';

const start = Date.parse('2026-12-29T01:30:00Z');
const day = 24 * 60 * 60_000;
const newer = (digest: string): NewestImage => ({
  state: 'newer',
  digests: [digest],
});

const container = (id: string, name = id, state = 'running') =>
  ({ id, names: [name], state }) as PlatformContainer;

describe(AutomaticUpdatesService.name, () => {
  let db: DataSource;
  let repository: AutomaticUpdatesRepository;
  let hosts: { id: string; name: string; state: string }[];
  let known: string[];
  let lists: Record<string, PlatformContainer[] | Error>;
  let images: Record<string, NewestImage>;
  let isEnabled: jest.Mock;
  let ends: Record<string, Partial<ContainerUpdate>>;
  const newestImages = jest.fn();
  const startUpdate = jest.fn();
  const progress = jest.fn();
  const read = jest.fn();
  const report = jest.fn();
  let service: AutomaticUpdatesService;

  const listOf = async (hostId: string) => {
    const list = lists[hostId] ?? [];
    if (list instanceof Error) throw list;
    return list;
  };

  beforeEach(async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'], now: start });
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    db = await openTestDatabase([ContainerAutomaticUpdate]);
    repository = new AutomaticUpdatesRepository(
      db.getRepository(ContainerAutomaticUpdate),
    );
    hosts = [
      { id: 'local', name: 'This host', state: 'connected' },
      { id: 'nas', name: 'nas', state: 'connected' },
    ];
    known = ['local', 'nas'];
    lists = { local: [container('one', 'web')] };
    images = {};
    ends = {};
    isEnabled = jest.fn(() => true);
    newestImages
      .mockReset()
      .mockImplementation(
        async (_hostId: string, ids: string[]) =>
          new Map(ids.map((id) => [id, images[id] ?? { state: 'current' }])),
      );
    startUpdate
      .mockReset()
      .mockImplementation(async (_hostId: string, id: string) => ({ id }));
    progress
      .mockReset()
      .mockImplementation(async (_hostId: string, id: string) => ({
        id,
        containerId: `new ${id}`,
        phase: 'updated',
        message: null,
        ...ends[id],
      }));
    read.mockReset().mockImplementation(async (hostId: string, id: string) => ({
      container: (await listOf(hostId)).find((one) => one.id === id),
    }));
    report.mockReset();
    service = new AutomaticUpdatesService(
      repository,
      {
        containersOf: listOf,
        read,
      } as unknown as AutomaticUpdateSettingsService,
      {
        newestImages,
        start: startUpdate,
        progress,
      } as unknown as DockerContainerUpdateService,
      { report } as unknown as ContainerActivityService,
      { isEnabled } as unknown as FeatureFlagsService,
      {
        list: async () => hosts,
        isKnown: (id: string) => known.includes(id),
      } as unknown as DockerHostsPort,
    );
  });

  afterEach(async () => {
    service.onModuleDestroy();
    await db.destroy();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  const choose = (
    containerName: string,
    containerId: string,
    { hostId = 'local', delayDays = 0, enabled = true } = {},
  ) =>
    repository.set({ hostId, containerName, containerId, enabled, delayDays });

  const web = async () => {
    const row = await repository.find({
      hostId: 'local',
      containerName: 'web',
    });
    return row && { ...row, shown: repository.resultOf(row) };
  };

  const runOn = (days: number) => {
    jest.setSystemTime(start + days * day);
    return service.run('Nightly');
  };

  it('asks nobody when no container was chosen', async () => {
    await choose('web', 'one', { enabled: false });
    await runOn(0);
    expect(newestImages).not.toHaveBeenCalled();
    expect(startUpdate).not.toHaveBeenCalled();
  });

  it('updates a container, stores its new id and reports it', async () => {
    await choose('web', 'one');
    images.one = newer('b');
    ends.one = { message: 'The old container could not be removed.' };
    await runOn(0);
    expect(newestImages).toHaveBeenCalledWith('local', ['one']);
    expect(startUpdate).toHaveBeenCalledWith('local', 'one');
    await expect(web()).resolves.toMatchObject({
      containerId: 'new one',
      attemptedDigest: null,
      candidateDigest: null,
      checkedAt: new Date(start),
      result: 'updated',
      message: 'The old container could not be removed.',
    });
    expect(report).toHaveBeenCalledWith({
      action: 'update',
      outcome: 'succeeded',
      result: 'updated',
      hostId: 'local',
      containerId: 'new one',
      containerName: 'web',
      taskName: 'Nightly',
      at: expect.any(String) as string,
    });
  });

  it('waits from when it first saw an image, and starts again for another', async () => {
    await choose('web', 'one', { delayDays: 2 });
    images.one = newer('b');
    await runOn(0);
    await runOn(1);
    await expect(web()).resolves.toMatchObject({ result: 'waiting' });
    images.one = newer('c');
    await runOn(1.9);
    await runOn(3);
    expect(startUpdate).not.toHaveBeenCalled();
    // A few minutes early are no reason to wait for another night.
    await runOn(3.89);
    expect(startUpdate).toHaveBeenCalledTimes(1);
  });

  it('does not try an image again that did not work, but the next one', async () => {
    await choose('web', 'one');
    images.one = newer('b');
    ends.one = { phase: 'restored', containerId: 'one', message: 'Exit 1.' };
    await expect(runOn(0)).rejects.toThrow('web (This host)');
    const rolledBack = { result: 'rolled-back', message: 'Exit 1.' };
    await expect(web()).resolves.toMatchObject(rolledBack);
    await runOn(1);
    images.one = { state: 'unanswered' };
    await runOn(2);
    await expect(web()).resolves.toMatchObject({
      ...rolledBack,
      checkedAt: new Date(start + 2 * day),
    });
    expect(startUpdate).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledTimes(1);

    images.one = newer('c');
    ends.one = {};
    await runOn(3);
    expect(startUpdate).toHaveBeenCalledTimes(2);
    await expect(web()).resolves.toMatchObject({ result: 'updated' });
  });

  it('tries a failed update again only when it changed nothing', async () => {
    await choose('web', 'one');
    images.one = newer('b');
    ends.one = { phase: 'failed', message: 'The pull broke off.' };
    await expect(runOn(0)).rejects.toThrow('web');
    await expect(web()).resolves.toMatchObject({
      result: 'failed',
      message: 'The pull broke off.',
      attemptedDigest: null,
    });
    // The old container was left stopped.
    read.mockResolvedValue({ container: container('one', 'web', 'exited') });
    await expect(runOn(1)).rejects.toThrow('web');
    await runOn(2);
    expect(startUpdate).toHaveBeenCalledTimes(2);
  });

  it('never sends an update again whose answer was lost', async () => {
    await choose('web', 'one');
    images.one = newer('b');
    startUpdate.mockRejectedValue(
      engineRejection(new EngineError('connection-lost')),
    );
    await expect(runOn(0)).rejects.toThrow('web');
    await expect(web()).resolves.toMatchObject({ shown: 'uncertain' });
    await runOn(1);
    expect(startUpdate).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: 'uncertain' }),
    );
    // It had gone well after all.
    images.one = { state: 'current' };
    await runOn(2);
    await expect(web()).resolves.toMatchObject({
      result: 'current',
      attemptedDigest: null,
    });
  });

  it('does not know the end of an update that its host forgot', async () => {
    await choose('web', 'one');
    images.one = newer('b');
    progress.mockRejectedValue(new RequestRejectedError('not_found', 'Gone.'));
    await expect(runOn(0)).rejects.toThrow('web');
    await expect(web()).resolves.toMatchObject({ shown: 'uncertain' });
  });

  it('leaves a host alone that is away, turned off or does not answer', async () => {
    hosts[1].state = 'unreachable';
    hosts.push({ id: 'attic', name: 'attic', state: 'connected' });
    known.push('attic', 'off');
    lists.attic = new Error('Away.');
    for (const hostId of ['nas', 'attic', 'off'])
      await choose('db', 'two', { hostId });
    await runOn(0);
    expect(newestImages).not.toHaveBeenCalled();
    for (const hostId of ['nas', 'attic', 'off'])
      await expect(
        repository.find({ hostId, containerName: 'db' }),
      ).resolves.toMatchObject({ checkedAt: null, result: null });
  });

  it.each([
    ['its host went away', engineRejection(new EngineError('unavailable'))],
    [
      'a restore began',
      new ConflictException(errorBody('restore_in_progress', 'Restoring.')),
    ],
  ])('starts nothing more when %s, and goes on later', async (_when, error) => {
    lists.local = [container('one', 'web'), container('two', 'db')];
    await choose('web', 'one');
    await choose('db', 'two');
    images = { one: newer('b'), two: newer('b') };
    startUpdate.mockRejectedValueOnce(error);
    await runOn(0);
    expect(startUpdate).toHaveBeenCalledTimes(1);
    expect(report).not.toHaveBeenCalled();
    startUpdate.mockClear();
    await runOn(1);
    expect(startUpdate).toHaveBeenCalledTimes(2);
  });

  it('says why a container was passed over, and tries it the next night', async () => {
    await choose('web', 'one');
    images.one = newer('b');
    const message = 'This container is paused. Resume it first.';
    startUpdate.mockRejectedValue(
      new RequestRejectedError('conflict', message),
    );
    await runOn(0);
    await expect(web()).resolves.toMatchObject({ result: 'skipped', message });
    await runOn(1);
    expect(startUpdate).toHaveBeenCalledTimes(2);
    images.one = { state: 'no-updates', reason: 'One exact image.' };
    await runOn(2);
    await expect(web()).resolves.toMatchObject({
      result: 'skipped',
      message: 'One exact image.',
      candidateDigest: null,
    });
    images.one = { state: 'unanswered' };
    await runOn(3);
    await expect(web()).resolves.toMatchObject({
      result: 'unchecked',
      message: null,
    });
    expect(report).not.toHaveBeenCalled();
  });

  it('says that an agent is too old', async () => {
    await choose('web', 'one');
    newestImages.mockRejectedValue(
      engineRejection(new EngineError('unsupported')),
    );
    await runOn(0);
    await expect(web()).resolves.toMatchObject({
      result: 'unchecked',
      message: expect.stringContaining('too old') as string,
    });
  });

  it('updates one at a time on a host, and hosts side by side', async () => {
    lists = {
      local: [container('one', 'web'), container('two', 'db')],
      nas: [container('three', 'web')],
    };
    await choose('web', 'one');
    await choose('db', 'two');
    await choose('web', 'three', { hostId: 'nas' });
    images = { one: newer('b'), two: newer('b'), three: newer('b') };
    const open = new Map<string, () => void>();
    progress.mockImplementation(
      (_hostId: string, id: string) =>
        new Promise((resolve) => {
          open.set(id, () =>
            resolve({ phase: 'updated', containerId: id, message: null }),
          );
        }),
    );
    const run = service.run('Nightly');
    expect(service.run('Another')).toBe(run);
    const until = async (size: number) => {
      while (open.size < size)
        await new Promise((resolve) => setImmediate(resolve));
    };
    await until(2);
    expect(startUpdate).toHaveBeenCalledTimes(2);
    const first = open.has('one') ? 'one' : 'two';
    expect([...open.keys()].sort()).toEqual([first, 'three'].sort());
    open.get(first)?.();
    await until(3);
    for (const end of open.values()) end();
    await run;
    expect(startUpdate).toHaveBeenCalledTimes(3);
  });

  it('follows a container that is renamed while it is updated', async () => {
    await choose('web', 'one');
    images.one = newer('b');
    progress.mockImplementation(async () => {
      await expect(web()).resolves.toMatchObject({ shown: 'updating' });
      await repository.rename(
        { hostId: 'local', containerName: 'web' },
        'shop',
      );
      return { phase: 'updated', containerId: 'new', message: null };
    });
    await runOn(0);
    await expect(web()).resolves.toBeNull();
    await expect(
      repository.find({ hostId: 'local', containerName: 'shop' }),
    ).resolves.toMatchObject({ containerId: 'new', result: 'updated' });
  });

  it('starts nothing that was turned off since the run began', async () => {
    lists.local = [container('one', 'web'), container('two', 'db')];
    await choose('db', 'two');
    await choose('web', 'one');
    images = { one: newer('b'), two: newer('b') };
    startUpdate.mockImplementation(async (_hostId: string, id: string) => {
      await choose(id === 'one' ? 'db' : 'web', id === 'one' ? 'two' : 'one', {
        enabled: false,
      });
      return { id };
    });
    await runOn(0);
    expect(startUpdate).toHaveBeenCalledTimes(1);
  });

  it('stops when Docker is turned off', async () => {
    await choose('web', 'one');
    images.one = newer('b');
    isEnabled.mockReturnValue(false);
    await runOn(0);
    expect(startUpdate).not.toHaveBeenCalled();
  });

  it('follows a container renamed elsewhere, and forgets those that are gone', async () => {
    lists.local = [container('one', 'shop')];
    await choose('web', 'one');
    await choose('db', 'two');
    await choose('far', 'three', { hostId: 'removed' });
    await runOn(0);
    const kept = await repository.enabled();
    expect(kept.map(({ containerName }) => containerName)).toEqual(['shop']);
    expect(newestImages).toHaveBeenCalledWith('local', ['one']);
  });

  it('does nothing to what an update left behind when it was cut short', async () => {
    lists.local = [container('one', 'web-before-0a1b2c3d', 'exited')];
    await choose('web', 'one');
    await runOn(0);
    expect(newestImages).not.toHaveBeenCalled();
    await expect(web()).resolves.toMatchObject({ containerId: 'one' });
  });
});

it('runs every night for Docker, on from the start', async () => {
  const run = jest.fn(async () => undefined);
  const register = jest.fn<void, [ScheduledTaskActionContribution]>();
  new AutomaticUpdatesScheduledTaskAction({ register }, {
    run,
  } as unknown as AutomaticUpdatesService);
  const [action] = register.mock.calls[0];
  expect(action).toMatchObject({
    type: 'update_containers',
    featureFlag: 'feature.docker',
    predefined: [
      { key: 'update-containers', enabled: true, cronExpression: '30 1 * * *' },
    ],
  });
  await action.run(null, { taskName: 'Nightly' });
  expect(run).toHaveBeenCalledWith('Nightly');
});
