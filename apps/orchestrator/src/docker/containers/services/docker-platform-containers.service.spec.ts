import { describe, it, expect, vi, type Mock } from 'vitest';
import { RequestRejectedError } from '../../../common/errors/request-rejected.error';
import { EngineError, type EngineRef } from '@rebroid/engine-adapter/contracts';
import {
  fakeContainer,
  fakeEnginePorts,
  fakeId,
} from '@rebroid/engine-adapter/testing';
import type { ManagedRuntimeOwner } from '../../contracts/managed-runtimes.port';
import type { DockerContainerAccess } from '@rebroid/core/contracts/docker';
import { DockerPlatformContainersService } from './docker-platform-containers.service';

const entries = [{ stream: 'stdout', timestamp: null, text: 'output' }];
const bytes = 2 * 1024 * 1024;

it('caps log reads by line count and bytes', async () => {
  const getBoundedContainerLogEntries = vi.fn().mockResolvedValue(entries);
  const docker = new DockerPlatformContainersService(
    {} as never,
    {} as never,
    { getBoundedContainerLogEntries } as never,
    {} as never,
    {} as never,
    [],
    {} as never,
  );

  await expect(
    docker.getPlatformContainerLogs('container', 2000),
  ).resolves.toMatchObject({ entries, source: 'container' });
  expect(getBoundedContainerLogEntries).toHaveBeenCalledWith('container', {
    tail: 1000,
    maxBytes: bytes,
  });
  expect(getBoundedContainerLogEntries).toHaveBeenCalledTimes(1);
});

it('limits a log read to a recent window on the host clock', async () => {
  vi.useFakeTimers({ now: new Date('2026-12-10T13:00:00Z') });
  const getBoundedContainerLogEntries = vi.fn().mockResolvedValue(entries);
  const docker = new DockerPlatformContainersService(
    {} as never,
    {} as never,
    { getBoundedContainerLogEntries } as never,
    {} as never,
    {} as never,
    [],
    {} as never,
  );
  await docker.getPlatformContainerLogs('container', 100, 3600);
  vi.useRealTimers();
  expect(getBoundedContainerLogEntries).toHaveBeenCalledWith('container', {
    tail: 100,
    maxBytes: bytes,
    since: Date.parse('2026-12-10T12:00:00Z') / 1000,
  });
});

it('reads a shorter tail when the requested tail exceeds the byte limit', async () => {
  const getBoundedContainerLogEntries = vi
    .fn()
    .mockRejectedValueOnce(
      new RequestRejectedError(
        'too_large',
        'The container log tail exceeds the read limit.',
      ),
    )
    .mockResolvedValueOnce(entries);
  const docker = new DockerPlatformContainersService(
    {} as never,
    {} as never,
    { getBoundedContainerLogEntries } as never,
    {} as never,
    {} as never,
    [],
    {} as never,
  );

  await expect(
    docker.getPlatformContainerLogs('container'),
  ).resolves.toMatchObject({ entries });
  expect(getBoundedContainerLogEntries.mock.calls).toEqual([
    ['container', { tail: 500, maxBytes: bytes }],
    ['container', { tail: 20, maxBytes: bytes }],
  ]);
});

const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

it.each(['stop', 'remove'] as const)(
  'drains workflow operations before platform %s and uses the inspected container ID',
  async (action) => {
    const stopContainer = vi.fn();
    const removeContainer = vi.fn();
    const docker = new DockerPlatformContainersService(
      {} as never,
      {
        containers: {
          changeTarget: async () => ({
            id: 'full-container-id',
            kind: 'android',
            applicationId: 'app',
            refusal: null,
          }),
          stop: async ({ id }: EngineRef) => stopContainer(id),
          remove: async ({ id }: EngineRef, options: object) =>
            removeContainer(id, options),
        },
      } as never,
      {} as never,
      {} as never,
      {} as never,
      [],
      {} as never,
    );
    const entered = deferred();
    const release = deferred();
    const admit = vi.fn(async (_target, operation: () => Promise<void>) => {
      entered.resolve();
      await release.promise;
      await operation();
    });
    const mutation =
      action === 'stop'
        ? docker.stopPlatformContainer('alias', admit)
        : docker.removePlatformContainer('alias', true, admit);
    try {
      await entered.promise;
      expect(admit).toHaveBeenCalledWith(
        { id: 'full-container-id', applicationId: 'app' },
        expect.any(Function),
      );
      expect(stopContainer).not.toHaveBeenCalled();
      expect(removeContainer).not.toHaveBeenCalled();
    } finally {
      release.resolve();
      await mutation;
    }
    if (action === 'stop') {
      expect(stopContainer).toHaveBeenCalledWith('full-container-id');
    } else {
      expect(removeContainer).toHaveBeenCalledWith('full-container-id', {
        force: true,
      });
    }
  },
);

const createService = (
  labels: Record<string, string> = {},
  runtimes: ManagedRuntimeOwner[] = [],
  access: DockerContainerAccess | null = {
    ownService: false,
    hostAccess: null,
  },
) => {
  const fake = fakeEnginePorts();
  const target = fakeContainer({ name: 'alias', running: false, labels });
  fake.state.containers.push(target);
  const docker = new DockerPlatformContainersService(
    { readForPage: (read: () => Promise<unknown>) => read() } as never,
    fake.ports,
    {} as never,
    {} as never,
    {} as never,
    runtimes,
    { read: async () => access, of: async () => access } as never,
  );
  /** The changes that were sent, with the ids they were sent for. */
  const changes = () =>
    fake.calls
      .filter(({ method }) =>
        /\.(start|stop|restart|kill|pause|unpause|rename|remove)$/.test(method),
      )
      .map(({ method, args: [ref] }) => [method, (ref as EngineRef).id]);
  return { docker, fake, target, changes };
};

const ownedBy = (kind: string, id = 'm1') => ({
  'com.rebroid.managed': 'true',
  'com.rebroid.kind': kind,
  'com.rebroid.application-id': id,
});

const ownerOf = (kind: string, ...existing: string[]) => ({
  kind,
  findExistingIds: vi.fn(async () => new Set(existing)),
});

describe('startPlatformContainer', () => {
  it('starts a platform container by its inspected ID', async () => {
    const { docker, changes } = createService();

    await expect(docker.startPlatformContainer('alias')).resolves.toEqual({
      id: 'alias',
      started: true,
    });
    expect(changes()).toEqual([['containers.start', fakeId('alias')]]);
  });

  it('refuses device containers, which start through their device', async () => {
    const { docker, changes } = createService({
      'com.rebroid.managed': 'true',
      'com.rebroid.application-id': 'app',
    });

    await expect(docker.startPlatformContainer('alias')).rejects.toMatchObject({
      rejection: 'conflict',
      message: expect.stringContaining(
        'Start device containers from their device',
      ),
    });
    expect(changes()).toEqual([]);
  });

  it.each([
    ['of another machine', 'lab-machine', /belongs to a machine/],
    ['of Rebroid itself', 'platform', /Rebroid manages this container/],
  ])('refuses a container %s without naming devices', async (_, kind, text) => {
    const { docker, changes } = createService(ownedBy(kind), [
      ownerOf('lab-machine', 'm1'),
    ]);

    await expect(docker.startPlatformContainer('alias')).rejects.toMatchObject({
      rejection: 'conflict',
      message: expect.stringMatching(text),
    });
    expect(changes()).toEqual([]);
  });
});

describe('a change of an ordinary container', () => {
  const actions = ['restart', 'kill', 'pause', 'unpause'] as const;

  it.each(actions)('sends %s for its inspected ID', async (action) => {
    const { docker, target, changes } = createService();
    Object.assign(target.State, {
      Running: action !== 'restart',
      Paused: action === 'unpause',
    });

    await expect(
      docker.changePlatformContainer('alias', action),
    ).resolves.toEqual({ id: 'alias', changed: true });
    expect(changes()).toEqual([[`containers.${action}`, fakeId('alias')]]);
  });

  const edit = { changes: {}, acceptNewImage: false };
  const copy = { name: 'shop', start: false };

  it('renames it', async () => {
    const { docker, target } = createService();
    await docker.renamePlatformContainer('alias', 'shop');
    expect(target.Name).toBe('/shop');
  });

  it.each([
    ['a device', ownedBy('android'), undefined, /belongs to a device/],
    ['a machine', ownedBy('lab-machine'), undefined, /belongs to a machine/],
    [
      'Rebroid itself',
      {},
      { ownService: true, hostAccess: null },
      /part of Rebroid/,
    ],
    ['nobody knows whom', {}, null, /cannot tell/],
  ])('is refused for one of %s', async (_, labels, access, message) => {
    const { docker, changes } = createService(
      labels,
      [ownerOf('lab-machine', 'm1')],
      access,
    );
    for (const change of [
      ...actions.map(
        (action) => () => docker.changePlatformContainer('alias', action),
      ),
      () => docker.renamePlatformContainer('alias', 'shop'),
      () => docker.startPlatformContainerUpdate('alias'),
      () => docker.startPlatformContainerEdit('alias', edit),
      () => docker.copyPlatformContainer('alias', { ...edit, ...copy }),
    ])
      await expect(change()).rejects.toMatchObject({
        rejection: 'conflict',
        message: expect.stringMatching(message),
      });
    await expect(docker.getPlatformContainerSettings('alias')).resolves.toEqual(
      {
        editRefusal: expect.stringMatching(message),
        copyRefusal: expect.stringMatching(message),
        values: null,
      },
    );
    expect(changes()).toEqual([]);
  });

  it('knows no settings of one that is gone', async () => {
    const { docker } = createService();
    await expect(
      docker.getPlatformContainerSettings('gone'),
    ).rejects.toMatchObject({ rejection: 'not_found' });
  });
});

it.each(['stop', 'remove'] as const)(
  'refuses to %s a service of Rebroid before anything is admitted',
  async (action) => {
    const { docker, changes } = createService({}, [], {
      ownService: true,
      hostAccess: null,
    });
    const admit = vi.fn();
    await expect(
      action === 'stop'
        ? docker.stopPlatformContainer('alias', admit)
        : docker.removePlatformContainer('alias', true, admit),
    ).rejects.toMatchObject({
      rejection: 'conflict',
      message: expect.stringMatching(/Rebroid's own services/),
    });
    expect(admit).not.toHaveBeenCalled();
    expect(changes()).toEqual([]);
  },
);

it('starts a service of Rebroid that is off', async () => {
  const { docker, changes } = createService({}, [], {
    ownService: true,
    hostAccess: null,
  });
  await docker.startPlatformContainer('alias');
  expect(changes()).toEqual([['containers.start', fakeId('alias')]]);
});

describe('a container of another kind of machine', () => {
  const change = (
    docker: DockerPlatformContainersService,
    action: string,
    admit: Mock,
  ) =>
    action === 'stop'
      ? docker.stopPlatformContainer('alias', admit)
      : docker.removePlatformContainer('alias', true, admit);
  const admitAll = () =>
    vi.fn((_target: unknown, operation: () => Promise<void>) => operation());

  it.each(['stop', 'remove'])(
    'is not changed by a platform %s while its machine exists',
    async (action) => {
      const owner = ownerOf('lab-machine', 'm1');
      const { docker, changes } = createService(ownedBy('lab-machine'), [
        ownerOf('android', 'm1'),
        owner,
      ]);
      const admit = admitAll();

      await expect(change(docker, action, admit)).rejects.toMatchObject({
        rejection: 'conflict',
        message: expect.stringMatching(/belongs to a machine/),
      });
      expect(owner.findExistingIds).toHaveBeenCalledWith(['m1']);
      expect(admit).not.toHaveBeenCalled();
      expect(changes()).toEqual([]);
    },
  );

  it.each([
    ['whose machine is gone', 'lab-machine'],
    ['that nobody owns', 'platform'],
  ])('is changed on its own %s', async (_, kind) => {
    const { docker, changes } = createService(ownedBy(kind), [
      ownerOf('lab-machine'),
    ]);
    const admit = admitAll();

    await change(docker, 'remove', admit);
    expect(admit).toHaveBeenCalledWith(
      { id: fakeId('alias'), applicationId: null },
      expect.any(Function),
    );
    expect(changes()).toEqual([['containers.remove', fakeId('alias')]]);
  });
});

it.each([
  ['lab-machine', ['TOKEN=(hidden)', 'EMPTY=(hidden)']],
  ['android', ['TOKEN=a=b', 'EMPTY=']],
  ['platform', ['TOKEN=a=b', 'EMPTY=']],
])(
  'shows the environment of a container of kind %s as %j',
  async (kind, shown) => {
    const { docker, fake, target } = createService(ownedBy(kind));
    fake.state.images = [];
    target.Config.Env = ['TOKEN=a=b', 'EMPTY='];

    const { inspect } = await docker.getPlatformContainerDetails('alias');
    expect(inspect).toMatchObject({
      Id: target.Id,
      Config: { Image: 'postgres:17', Env: shown },
    });
  },
);

it('answers with the reason for a refusal before anything is admitted', async () => {
  const { docker } = createService();
  const admit = vi.fn();

  await expect(
    docker.stopPlatformContainer('guarded', admit),
  ).rejects.toMatchObject({
    rejection: 'conflict',
    message: 'This belongs to a guard.',
  });
  expect(admit).not.toHaveBeenCalled();
});

it('is content when an admitted container is gone already', async () => {
  const { docker, fake } = createService();
  const admit = vi.fn((_target: unknown, operation: () => Promise<void>) => {
    fake.state.removeContainer('alias', true);
    return operation();
  });

  await expect(
    docker.removePlatformContainer('alias', false, admit),
  ).resolves.toEqual({ id: 'alias', removed: true });
});

it('passes a failure of the engine on as it is', async () => {
  const { docker, fake } = createService();
  const cause = new Error('driver failed');
  fake.fail(
    'containers.start',
    new EngineError('failed', undefined, { cause }),
  );

  await expect(docker.startPlatformContainer('alias')).rejects.toBe(cause);
  await expect(
    docker.getPlatformContainerDetails('gone'),
  ).rejects.toMatchObject({
    rejection: 'not_found',
  });
});
