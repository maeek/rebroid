import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type {
  ContainerChanges,
  CopyContainer,
} from '@rebroid/core/contracts/docker';
import { setTimeout as delay } from 'node:timers/promises';
import { LOCAL_ENGINE_HOST } from '../contracts/engine-ports';
import { useEngineLog } from '../log';
import {
  fakeContainer,
  FakeEngineAnswer,
  fakeEngineGuard,
  fakeId,
  fakeImage,
  fakeNetwork,
  fakeVolume,
  openFakeEngine,
  type FakeEngine,
  type FakeEngineState,
} from '../testing';
import { localEnginePorts } from './local-engine-ports';

const hostId = LOCAL_ENGINE_HOST;
const db = { hostId, id: 'db' };
const cache = fakeId('volume /cache');
const secret = 'hunter2';
const ownId = fakeId('rebroid');
const changes: ContainerChanges = {
  env: { set: { PASSWORD: secret }, remove: [] },
};

let fake: FakeEngine;
let state: FakeEngineState;
let logged: string[];
let containers: ReturnType<typeof localEnginePorts>['containers'];

beforeEach(async () => {
  fake = await openFakeEngine();
  ({ state } = fake);
  logged = [];
  const log = (message: string) => void logged.push(message);
  useEngineLog({ debug: log, info: log, warn: log, error: log });
  containers = localEnginePorts({
    hostId,
    engine: fake.engine,
    guard: fakeEngineGuard,
    updateChecks: { pollMs: 2, steadyMs: 6, healthyWithinMs: 40, retryMs: 1 },
  }).containers;

  const container = state.container('db');
  container.Mounts.push({
    Type: 'volume',
    Name: cache,
    Destination: '/cache',
    RW: true,
  } as (typeof container.Mounts)[number]);
  state.volumes.push(fakeVolume(cache));
  state.connect('empty', 'db');
});

afterEach(async () => {
  expect(logged.join('\n')).not.toContain(secret);
  await fake.close();
});

const ended = async (id: string) => {
  for (;;) {
    const progress = await containers.updateProgress({ hostId, id });
    if (['updated', 'restored', 'failed'].includes(progress.phase))
      return progress;
    await delay(2);
  }
};
const edit = async (wanted = changes, acceptNewImage = false) =>
  ended(
    (await containers.startEdit(db, { changes: wanted, acceptNewImage })).id,
  );

const volumesOf = (container: string) =>
  state
    .container(container)
    .Mounts.map(({ Name, Destination }) => [Name, Destination]);
const ownVolumes = [
  ['data', '/data'],
  [cache, '/cache'],
];

/** Makes the first matching change fail, as the engine would. */
const failOnce = (
  method: 'create' | 'connect' | 'stop' | 'rename' | 'start',
  isMeant: (...args: string[]) => boolean,
  message = 'secret of the engine',
) => {
  const original = state[method].bind(state) as (...args: unknown[]) => unknown;
  let hasFailed = false;
  Object.assign(state, {
    [method]: (...args: string[]) => {
      if (hasFailed || !isMeant(...args)) return original(...args);
      hasFailed = true;
      throw new FakeEngineAnswer(500, message);
    },
  });
};
const isOld = (reference: string) => reference === fakeId('db');

const expectOldOneBack = () => {
  expect(state.containers).toHaveLength(4);
  const old = state.container('db');
  expect(old).toMatchObject({ Id: fakeId('db'), State: { Running: true } });
  expect(old.Config.Env).toBeUndefined();
  expect(volumesOf('db')).toEqual(ownVolumes);
  expect(state.volumes.map(({ Name }) => Name)).toEqual([
    'data',
    'old',
    'guarded',
    cache,
  ]);
};

describe('the edit of a container', () => {
  it('replaces it with the change and with everything it had', async () => {
    const progress = await edit();
    const now = state.container('db');
    expect(progress).toMatchObject({
      phase: 'updated',
      name: 'db',
      containerId: now.Id,
      message: null,
    });
    expect(now.Id).not.toBe(fakeId('db'));
    expect(now).toMatchObject({
      State: { Running: true },
      Config: { Image: 'postgres:17', Env: [`PASSWORD=${secret}`] },
    });
    expect(volumesOf('db')).toEqual(ownVolumes);
    expect(state.volumes).toHaveLength(4);
    expect(Object.keys(now.NetworkSettings.Networks)).toEqual(['lab', 'empty']);
    expect(state.containers).toHaveLength(4);
    expect(fake.changes().join()).not.toContain('/images/create');
  });

  it.each([
    ['is created', () => failOnce('create', () => true)],
    ['joins its networks', () => failOnce('connect', () => true)],
    ['is stopped', () => failOnce('stop', isOld)],
    ['makes room', () => failOnce('rename', isOld)],
    ['takes the name', () => failOnce('rename', (_id, name) => name === 'db')],
    ['starts', () => failOnce('start', (id) => !isOld(id))],
  ])(
    'brings the old one back when one of them never %s',
    async (_step, fail) => {
      fail();
      await expect(edit()).resolves.toMatchObject({
        phase: 'restored',
        containerId: fakeId('db'),
        message: 'The container engine could not complete the operation.',
      });
      expectOldOneBack();
    },
  );

  it('brings the old one back when the new one does not stay up', async () => {
    const start = state.start.bind(state);
    state.start = (reference) => {
      start(reference);
      const { Id, State } = state.container(reference);
      if (!isOld(Id)) Object.assign(State, { Running: false, ExitCode: 1 });
    };
    await expect(edit()).resolves.toMatchObject({
      phase: 'restored',
      message: 'The new container stopped with exit code 1.',
    });
    expectOldOneBack();
  });

  it('says so when the old one cannot be removed at the end', async () => {
    fake.on(
      new RegExp(`^DELETE /containers/${fakeId('db')}$`),
      (_request, response) => void response.writeHead(500).end('{}'),
    );
    const { phase, message } = await edit();
    expect(phase).toBe('updated');
    expect(message).toMatch(
      /^The old container could not be removed\. It is called db-before-[0-9a-f]{8}\.$/,
    );
    expect(volumesOf('db')).toEqual(ownVolumes);
  });

  it.each([
    ['port is already allocated', /port of the host .* already in use/],
    ['Address already in use', /fixed address .* already in use/],
    [
      'invalid mount config for type "bind": bind source path does not exist: /srv/x',
      /does not exist on the host/,
    ],
    [`invalid environment variable: PASSWORD=${secret}`, /engine/],
  ])(
    'explains a failure and not in the words of the engine: %s',
    async (text, why) => {
      failOnce('create', () => true, text);
      const { message } = await edit();
      expect(message).toMatch(why);
      expect(message).not.toContain(secret);
      expect(message).not.toContain('/srv/x');
      expectOldOneBack();
    },
  );

  describe('when the name of the image belongs to another one', () => {
    const next = `sha256:${fakeId('next')}`;
    const move = () => {
      const [old] = state.images;
      old.RepoTags = [];
      state.images.push(fakeImage('postgres:17', {}, next));
    };

    it('is refused until that is accepted', async () => {
      move();
      await expect(edit()).rejects.toMatchObject({
        kind: 'conflict',
        message: expect.stringContaining('another image') as string,
      });
      expect(fake.changes()).toEqual([]);
      await expect(edit(changes, true)).resolves.toMatchObject({
        phase: 'updated',
      });
      expect(state.container('db')).toMatchObject({
        Image: next,
        Config: { Image: 'postgres:17' },
      });
    });

    it('is undone when it moves just then', async () => {
      const create = state.create.bind(state);
      state.create = (...args) => {
        move();
        return create(...args);
      };
      await expect(edit()).resolves.toMatchObject({
        phase: 'restored',
        message: expect.stringContaining(
          'was changed in the meantime',
        ) as string,
      });
      expectOldOneBack();
      expect(fake.changes().join()).not.toContain('/stop');
    });
  });

  it.each([
    [
      'is gone from the host',
      () => (state.images = []),
      changes,
      /no longer on this host\. Pull it first/,
    ],
    [
      'is removed when it stops',
      () => (state.container('db').HostConfig.AutoRemove = true),
      changes,
      /cannot be edited/,
    ],
    ['is paused', () => state.pause('db', true), changes, /Resume it first/],
    [
      'has a port that another one uses',
      () =>
        state.containers.push(fakeContainer({ name: 'cache', hostPort: 6379 })),
      {
        ports: [
          { containerPort: 80, protocol: 'tcp', hostIp: null, hostPort: 6379 },
        ],
      } as ContainerChanges,
      /Port 6379 of the host is already in use by cache/,
    ],
    [
      'would mount a volume of a machine',
      () =>
        state.volumes.push(
          fakeVolume('disk', { 'com.rebroid.managed': 'true' }),
        ),
      {
        mounts: [
          { type: 'volume', source: 'disk', target: '/disk', readOnly: true },
        ],
      } as ContainerChanges,
      /Rebroid manages the volume disk/,
    ],
    ['has no change', () => undefined, {}, /nothing to change/],
  ])(
    'is refused before anything happens when it %s',
    async (_why, prepare, wanted, why) => {
      prepare();
      await expect(edit(wanted)).rejects.toMatchObject({
        message: expect.stringMatching(why) as string,
      });
      expect(fake.changes()).toEqual([]);
    },
  );

  it('is refused while others use its network', async () => {
    state.container('web').HostConfig.NetworkMode = `container:${fakeId('db')}`;
    await expect(edit()).rejects.toMatchObject({
      message: expect.stringContaining('web') as string,
    });
    await expect(containers.settings(db)).resolves.toMatchObject({
      editRefusal: expect.stringContaining('web') as string,
      copyRefusal: null,
      values: { name: 'db' },
    });
  });

  it.each([
    { type: 'volume' as const, source: 'rebroid_keys' },
    { type: 'bind' as const, source: '/engine/rebroid_keys/_data/keyring' },
  ])('never mounts what Rebroid keeps for itself: $type', async (mount) => {
    const own = fakeContainer({ name: 'rebroid', id: ownId });
    own.Mounts.push({
      Type: 'volume',
      Name: 'rebroid_keys',
      Source: '/engine/rebroid_keys/_data',
      Destination: '/keys',
      RW: true,
    } as (typeof own.Mounts)[number]);
    state.containers.push(own);
    ({ containers } = localEnginePorts({
      hostId,
      engine: fake.engine,
      guard: {
        ...fakeEngineGuard,
        container: ({ Id }) => (Id === ownId ? 'own' : null),
      },
    }));
    await expect(
      edit({ mounts: [{ ...mount, target: '/mnt', readOnly: true }] }),
    ).rejects.toMatchObject({
      kind: 'refused',
      message: expect.stringContaining('rebroid_keys') as string,
    });
    expect(fake.changes()).toEqual([]);
  });

  it('never joins or is joined by another change of the same container', async () => {
    const first = await containers.startEdit(db, {
      changes,
      acceptNewImage: false,
    });
    const busy = { kind: 'conflict', message: /being edited/ };
    const copy = { name: 'db-2', start: false, changes, acceptNewImage: false };
    for (const action of [
      () => containers.startEdit(db, { changes, acceptNewImage: false }),
      () => containers.startUpdate(db),
      () => containers.copy(db, copy),
    ])
      await expect(action()).rejects.toMatchObject({
        ...busy,
        message: expect.stringMatching(busy.message) as string,
      });
    await expect(containers.settings(db)).resolves.toMatchObject({
      editRefusal: expect.stringMatching(busy.message) as string,
      values: null,
    });
    await ended(first.id);

    let finishPull = () => undefined as unknown;
    fake.on(/^POST \/images\/create$/, (_request, response) => {
      finishPull = () => response.end('{"status":"Downloading"}\n');
    });
    const update = await containers.startUpdate(db);
    await expect(
      containers.startEdit(db, { changes, acceptNewImage: false }),
    ).rejects.toMatchObject({
      message: expect.stringContaining('being updated') as string,
    });
    await expect(containers.startUpdate(db)).resolves.toEqual(update);
    while (!fake.changes().includes('POST /images/create')) await delay(2);
    finishPull();
  });

  it('starts once when it is asked for twice at once', async () => {
    const ask = () =>
      containers.startEdit(db, { changes, acceptNewImage: false });
    const results = await Promise.allSettled([ask(), ask()]);
    expect(results.map(({ status }) => status).sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
  });
});

describe('the copy of a container', () => {
  const copy = (request: Partial<CopyContainer> = {}) =>
    containers.copy(db, {
      name: 'db-2',
      start: true,
      changes: { ports: [] },
      acceptNewImage: false,
      ...request,
    });

  it('takes over what two can have, and says what it left out', async () => {
    const original = state.container('db');
    Object.assign(original.Config, {
      Hostname: 'shop',
      Labels: {
        role: 'store',
        'com.docker.compose.project': 'shop',
        'com.docker.compose.service': 'db',
      },
    });
    state.networks.push(
      fakeNetwork('private', { 'com.rebroid.managed': 'true' }),
    );
    state.connect('private', 'db');
    Object.assign(original.NetworkSettings.Networks.empty, {
      IPAMConfig: { IPv4Address: '172.20.0.9' },
      MacAddress: 'aa:bb:cc:dd:ee:ff',
      Aliases: ['db', 'store'],
    });
    const before = structuredClone(original);

    const { id, leftOut } = await copy();

    expect(leftOut).toEqual([
      { kind: 'network', value: 'private', network: null },
      { kind: 'address', value: '172.20.0.9', network: 'empty' },
      { kind: 'mac-address', value: 'aa:bb:cc:dd:ee:ff', network: 'empty' },
      { kind: 'alias', value: 'store', network: 'empty' },
      { kind: 'hostname', value: 'shop', network: null },
      { kind: 'compose-project', value: 'shop', network: null },
      { kind: 'volume', value: '/cache', network: null },
    ]);
    const made = state.container('db-2');
    expect(made).toMatchObject({
      Id: id,
      State: { Running: true },
      Config: { Image: 'postgres:17', Labels: { role: 'store' } },
    });
    expect(made.Config.Hostname).toBe(id.slice(0, 12));
    expect(made.NetworkSettings.Networks).toEqual({
      lab: { NetworkID: fakeId('network lab') },
      empty: { NetworkID: fakeId('network empty') },
    });
    // Its own volume at this path, not the one of the original.
    expect(made.HostConfig.Binds).toEqual(['data:/data']);
    expect(made.HostConfig.Mounts).toEqual([
      { Type: 'volume', Target: '/cache' },
    ]);
    expect(state.container('db')).toEqual(before);
    expect(fake.changes().join()).not.toContain(fakeId('db'));
  });

  it('is created with its changes, and stays off when asked to', async () => {
    const { id } = await copy({
      start: false,
      changes: {
        ...changes,
        mounts: [
          { type: 'volume', source: 'new', target: '/data', readOnly: false },
        ],
      },
    });
    const made = state.container(id);
    expect(made.State.Running).toBe(false);
    expect(made.Config.Env).toEqual([`PASSWORD=${secret}`]);
    expect(volumesOf(id)).toEqual([['new', '/data']]);
  });

  it('loses its only network when that is one of Rebroid', async () => {
    for (const network of ['lab', 'empty'])
      Object.assign(state.network(network), {
        Labels: { 'com.rebroid.managed': 'true' },
      });
    const { id, leftOut } = await copy();
    expect(leftOut.filter(({ kind }) => kind === 'network')).toHaveLength(2);
    expect(state.container(id).HostConfig.NetworkMode).toBe('none');
    expect(state.container(id).NetworkSettings.Networks).toEqual({});
  });

  it.each([
    ['joins its networks', () => failOnce('connect', () => true)],
    ['starts', () => failOnce('start', () => true)],
  ])('leaves nothing behind when it never %s', async (_step, fail) => {
    fail();
    await expect(copy()).rejects.toMatchObject({ kind: 'failed' });
    expectOldOneBack();
  });

  it('says so when it cannot be removed after a failure', async () => {
    failOnce('start', () => true, 'port is already allocated');
    fake.on(
      /^DELETE \/containers\//,
      (_request, response) => void response.writeHead(500).end('{}'),
    );
    await expect(copy()).rejects.toMatchObject({
      kind: 'conflict',
      message: expect.stringMatching(
        /already in use\. The unfinished copy db-2 could not be removed\.$/,
      ) as string,
    });
  });

  it('is refused for a taken name or port, and for a service of Swarm', async () => {
    await expect(copy({ name: 'web' })).rejects.toMatchObject({
      message: 'Another container already has this name.',
    });
    await expect(copy({ changes: {} })).rejects.toMatchObject({
      message: expect.stringContaining('15432') as string,
    });
    state.container('db').Config.Labels = {
      'com.docker.swarm.service.id': 's',
    };
    await expect(copy()).rejects.toMatchObject({ kind: 'conflict' });
    await expect(containers.settings(db)).resolves.toMatchObject({
      editRefusal: expect.stringContaining('Swarm') as string,
      copyRefusal: expect.stringContaining('Swarm') as string,
      values: null,
    });
    expect(fake.changes()).toEqual([]);
  });
});
