import { Logger } from '@nestjs/common';
import type { CreateContainerWorkspace } from '@rebroid/core/contracts/container-workspaces';
import {
  admin,
  alice,
  bob,
  openWorkspaceWorld,
  type WorkspaceSettings,
  type WorkspaceWorld,
} from '../testing/workspace-world';
import { diskLowRefusal } from '../../host-disk/testing/fake-host-disk';
import type { WorkspaceChange } from './workspace-changes';

jest.mock('node:timers/promises', () => ({
  setTimeout: jest.fn().mockResolvedValue(undefined),
}));

const cleared = [
  'stop container within 10 s',
  'remove container',
  'remove network',
  'remove guard',
  'remove policy',
];
const started = [
  'guard',
  'start container',
  'apply policy: applied',
  'release guard',
];

let world: WorkspaceWorld;

beforeAll(() => {
  Logger.overrideLogger(false);
});
beforeEach(async () => {
  world = await openWorkspaceWorld();
});
afterEach(() => world.close());

const reopen = async (settings: Partial<WorkspaceSettings>) => {
  await world.close();
  world = await openWorkspaceWorld(settings);
};
/** Asks for a workspace and answers it as the request does. */
const create = (dto: Partial<CreateContainerWorkspace> = {}, caller = alice) =>
  world.workspaces.create(caller, undefined, {
    name: 'Work',
    imageId: 'browser',
    ...dto,
  });
/** A workspace that runs, with only what happens next in `calls`. */
const running = async (dto: Partial<CreateContainerWorkspace> = {}) => {
  const { id } = await create(dto);
  expect(await world.settled(id)).toBe(true);
  world.containers.calls.length = 0;
  return id;
};
const viewOf = async (id: string) => {
  await world.settled(id);
  return world.workspaces.get(admin, id);
};
const rowOf = async (id: string) => (await world.rows.find(id))!;

describe('creating a workspace', () => {
  it('answers at once and starts it behind its firewall policy', async () => {
    const workspace = await create();
    expect(workspace).toMatchObject({
      name: 'Work',
      ownerUserId: 'alice',
      state: 'starting',
      memoryMb: 2_048,
      cpus: 1,
      problem: null,
    });
    const { id } = workspace;
    expect(await world.settled(id)).toBe(true);

    expect(world.containers.calls).toEqual([
      ...cleared,
      'create network 10.213.0.0/28',
      'create volume',
      'create container',
      ...started,
    ]);
    expect(await viewOf(id)).toMatchObject({ state: 'running', pull: null });
    expect(await rowOf(id)).toMatchObject({
      desiredState: 'running',
      containerId: 'container-1',
      networkName: `rebroid-workspace-${id}`,
      homeVolume: `rebroid-workspace-home-${id}`,
      subnet: '10.213.0.0/28',
      address: '10.213.0.2',
      reservation: null,
    });
  });

  it('makes nothing on the engine when it should not start', async () => {
    const { id, state } = await create({ start: false });
    expect(state).toBe('stopped');
    expect(world.containers.calls).toEqual([]);
    expect(await rowOf(id)).toMatchObject({
      desiredState: 'stopped',
      containerId: null,
      reservation: null,
    });
  });

  it('gives every workspace a subnet of its own, also those that are stopped', async () => {
    await create({ start: false });
    const second = await create({ start: false });
    expect((await rowOf(second.id)).subnet).toBe('10.213.0.16/28');
  });

  it('refuses an image Rebroid does not offer', async () => {
    await expect(create({ imageId: 'postgres' })).rejects.toMatchObject({
      status: 400,
    });
    expect(await world.rows.list()).toEqual([]);
  });

  it('refuses while a restore runs', async () => {
    await world.admission.close();
    await expect(create()).rejects.toMatchObject({
      response: { code: 'restore_in_progress' },
    });
  });

  it('refuses a start that the feature being turned off overtakes', async () => {
    world.setFeature('feature.container-workspaces', false);
    await expect(create()).rejects.toMatchObject({
      response: { code: 'feature_disabled' },
    });
    expect(await world.rows.list()).toEqual([]);
  });

  it('leaves no row when the start is refused', async () => {
    world.setFeature('feature.firewall', false);
    await expect(create()).rejects.toMatchObject({
      status: 409,
      response: { code: 'workspace_needs_firewall' },
    });
    expect(await world.rows.list()).toEqual([]);

    world.setFeature('feature.firewall', true);
    world.containers.silent = true;
    await expect(create()).rejects.toThrow();
    expect(await world.rows.list()).toEqual([]);
  });

  it('runs without the firewall where the deployment opens the local network', async () => {
    await reopen({ allowLan: true });
    world.setFeature('feature.firewall', false);
    expect((await viewOf(await running())).state).toBe('running');
  });
});

describe('the network of a workspace', () => {
  it('moves on from a subnet that something else on the host uses', async () => {
    world.containers.takenSubnets.add('10.213.0.0/28').add('10.213.0.16/28');
    const id = await running();
    expect(await rowOf(id)).toMatchObject({
      subnet: '10.213.0.32/28',
      address: '10.213.0.34',
    });
    expect(world.containers.of(id).container?.spec.network.ipv4).toBe(
      '10.213.0.34',
    );
    // The next one does not try them again.
    const next = await create({ start: false });
    expect((await rowOf(next.id)).subnet).toBe('10.213.0.48/28');
  });

  it('gives up after three other subnets', async () => {
    for (const last of [0, 16, 32, 48])
      world.containers.takenSubnets.add(`10.213.0.${last}/28`);
    const { id } = await create();
    expect(await viewOf(id)).toMatchObject({
      state: 'stopped',
      problem: { code: 'workspace_network_unavailable' },
    });
    expect(
      world.containers.calls.filter((call) => call.startsWith('create')),
    ).toEqual([
      'create network 10.213.0.0/28',
      'create network 10.213.0.16/28',
      'create network 10.213.0.32/28',
      'create network 10.213.0.48/28',
    ]);
  });

  it('refuses another workspace when every subnet is taken', async () => {
    await reopen({ workspaceSubnets: ['192.168.40.0/24'], maxPerUser: 100 });
    for (let made = 0; made < 16; made += 1) await create({ start: false });
    await expect(create({ start: false })).rejects.toMatchObject({
      response: { code: 'workspace_network_unavailable' },
    });
  });
});

describe('the image of a workspace', () => {
  it('is pulled once, by its digest, and the pull is shown', async () => {
    const pulls: unknown[] = [];
    world.changes.subscribe((change) => {
      if (change.kind === 'changed' && change.workspace.pull)
        pulls.push(change.workspace.pull);
    });
    let arrive = () => undefined as void;
    world.images.hold = new Promise((resolve) => (arrive = resolve));
    const { id } = await create();
    while (pulls.length === 0) await new Promise(setImmediate);
    expect(pulls[0]).toMatchObject({ phase: 'contacting-registry' });
    arrive();
    expect((await viewOf(id)).pull).toBeNull();
    await running();
    expect(world.images.pulled).toEqual([
      expect.stringMatching(/^linuxserver\/chromium@sha256:[a-f0-9]{64}$/),
    ]);
  });

  it('says that it could not be downloaded, and keeps nothing else', async () => {
    world.images.failure = new Error('toomanyrequests: secret-registry-text');
    const { id } = await create();
    const { state, problem } = await viewOf(id);
    expect(state).toBe('stopped');
    expect(problem).toEqual({
      code: 'upstream_error',
      message: 'The image could not be downloaded.',
    });
    expect(world.containers.of(id)).toEqual({
      container: undefined,
      network: undefined,
      volumes: [],
    });
  });
});

describe('a start that fails', () => {
  it.each(['create container', 'start container', 'guard'])(
    'leaves neither a container nor a network after: %s',
    async (step) => {
      if (step === 'guard') world.firewall.guardFails = true;
      world.containers.before = (call) => {
        if (call === step) throw new Error('The engine refused.');
      };
      const { id } = await create();
      expect(await world.settled(id)).toBe(false);
      const { container, network, volumes } = world.containers.of(id);
      expect(container).toBeUndefined();
      expect(network).toBeUndefined();
      // The home folder may hold data from before.
      expect(volumes).toHaveLength(1);
      expect(await rowOf(id)).toMatchObject({
        desiredState: 'stopped',
        containerId: null,
        reservation: null,
      });
      expect((await viewOf(id)).problem).toEqual(
        step === 'guard'
          ? expect.objectContaining({ code: 'workspace_needs_firewall' })
          : { code: 'internal', message: 'The engine refused.' },
      );
    },
  );

  it('runs nothing whose policy could not be applied', async () => {
    world.firewall.answer = { status: 'error', message: 'No rules.' };
    const { id } = await create();
    expect(await viewOf(id)).toMatchObject({
      state: 'stopped',
      problem: { code: 'workspace_needs_firewall' },
    });
    expect(world.containers.of(id).container).toBeUndefined();
  });

  it('is cleaned up later when the engine went silent, and counts until then', async () => {
    world.containers.before = (call) => {
      if (call === 'start container') world.containers.silent = true;
    };
    world.firewall.answer = { status: 'error', message: 'No address.' };
    const { id } = await create();
    expect(await world.settled(id)).toBe(false);
    expect(await rowOf(id)).toMatchObject({
      desiredState: 'running',
      reservation: expect.any(String),
    });
    expect((await viewOf(id)).state).toBe('unknown');

    world.containers.silent = false;
    await world.watch.check();
    expect(world.containers.of(id).container).toBeUndefined();
    expect(await rowOf(id)).toMatchObject({
      desiredState: 'stopped',
      reservation: null,
    });
  });

  it('ends when the feature is turned off before the container starts', async () => {
    world.containers.before = (call) => {
      if (call === 'create container')
        world.setFeature('feature.container-workspaces', false);
    };
    const { id } = await create();
    expect(await world.settled(id)).toBe(false);
    expect(world.containers.calls).not.toContain('start container');
    expect(world.containers.of(id).container).toBeUndefined();
  });
});

describe('starting and stopping', () => {
  it('stops with 10 seconds for the programs, and keeps the container', async () => {
    const id = await running();
    expect((await world.workspaces.stop(alice, id)).state).toBe('stopping');
    expect((await viewOf(id)).state).toBe('stopped');
    expect(world.containers.calls).toEqual(['stop container within 10 s']);
    // Stopping again asks the engine nothing.
    expect((await world.workspaces.stop(alice, id)).state).toBe('stopped');
    expect(world.containers.calls).toHaveLength(1);
  });

  it('starts with a new container and token, and the same home folder', async () => {
    const id = await running();
    const before = world.containers.of(id).container!;
    await world.workspaces.stop(alice, id);
    await world.settled(id);
    expect((await world.workspaces.start(alice, undefined, id)).state).toBe(
      'starting',
    );
    expect((await viewOf(id)).state).toBe('running');
    const after = world.containers.of(id).container!;
    expect(after.id).not.toBe(before.id);
    expect(after.spec.env[0]).not.toBe(before.spec.env[0]);
    expect(after.spec.volumes).toEqual(before.spec.volumes);
  });

  it('changes nothing about one that runs', async () => {
    const id = await running();
    expect((await world.workspaces.start(alice, undefined, id)).state).toBe(
      'running',
    );
    expect(world.containers.calls).toEqual([]);
  });

  it('starts one again whose container stopped by itself', async () => {
    const id = await running();
    world.containers.of(id).container!.running = false;
    expect((await world.workspaces.start(alice, undefined, id)).state).toBe(
      'starting',
    );
    expect((await viewOf(id)).state).toBe('running');
  });

  it('ends a start at once when it is stopped during the pull', async () => {
    world.images.hold = new Promise(() => undefined);
    const { id } = await create();
    while (world.images.pulled.length === 0) await new Promise(setImmediate);
    await world.workspaces.stop(alice, id);
    expect(await viewOf(id)).toMatchObject({ state: 'stopped', problem: null });
    expect(world.containers.calls).not.toContain('create container');
  });

  it('admits one of two starts at the same time', async () => {
    const { id } = await create({ start: false });
    const answers = await Promise.allSettled([
      world.workspaces.start(alice, undefined, id),
      world.workspaces.start(alice, undefined, id),
    ]);
    expect(answers.map(({ status }) => status)).toContain('fulfilled');
    await world.settled(id);
    expect(
      world.containers.calls.filter((call) => call === 'create container'),
    ).toHaveLength(1);
  });

  it('gives a workspace the image that Rebroid names now', async () => {
    const { id } = await create({ start: false });
    await world.db.query(
      `UPDATE container_workspaces SET imageDigest = 'sha256:old'`,
    );
    expect((await viewOf(id)).image.updateAvailable).toBe(true);
    await world.workspaces.start(alice, undefined, id);
    expect((await viewOf(id)).image).toMatchObject({
      digest: expect.stringMatching(/^sha256:[a-f0-9]{64}$/),
      updateAvailable: false,
    });
  });
});

describe('deleting a workspace', () => {
  it.each([
    [false, 1],
    [true, 0],
  ])(
    'removes all it had on the engine, with its home folder: %s',
    async (deleteHome, volumesLeft) => {
      const id = await running();
      const changes: WorkspaceChange[] = [];
      world.changes.subscribe((change) => changes.push(change));
      expect(
        (await world.workspaces.remove(alice, id, { deleteHome })).state,
      ).toBe('removing');
      expect(await world.settled(id)).toBe(true);
      expect(world.containers.calls).toEqual([
        ...cleared,
        ...(deleteHome ? ['remove volume'] : []),
      ]);
      const { container, network, volumes } = world.containers.of(id);
      expect(container).toBeUndefined();
      expect(network).toBeUndefined();
      expect(volumes).toHaveLength(volumesLeft);
      expect(await world.rows.find(id)).toBeNull();
      await world.changes.publish(id);
      expect(changes).toContainEqual({ kind: 'removed', id });
    },
  );

  it('keeps the workspace when the engine does not let it finish', async () => {
    const id = await running();
    world.containers.before = (call) => {
      if (call === 'remove network') throw new Error('It is in use.');
    };
    await world.workspaces.remove(alice, id, { deleteHome: true });
    expect(await world.settled(id)).toBe(false);
    expect(world.containers.of(id).volumes).toHaveLength(1);
    expect((await viewOf(id)).problem).toEqual({
      code: 'internal',
      message: 'It is in use.',
    });

    world.containers.before = () => undefined;
    await world.workspaces.remove(alice, id, { deleteHome: true });
    expect(await world.settled(id)).toBe(true);
    expect(await world.rows.find(id)).toBeNull();
  });
});

describe('who may use a workspace', () => {
  it('is hidden from other accounts, and open to administrators', async () => {
    const id = await running();
    const missing = {
      status: 404,
      response: { code: 'not_found' },
    };
    const { workspaces } = world;
    await expect(workspaces.get(bob, id)).rejects.toMatchObject(missing);
    await expect(workspaces.stop(bob, id)).rejects.toMatchObject(missing);
    await expect(workspaces.start(bob, undefined, id)).rejects.toMatchObject(
      missing,
    );
    await expect(
      workspaces.remove(bob, id, { deleteHome: true }),
    ).rejects.toMatchObject(missing);
    expect(world.containers.calls).toEqual([]);
    expect((await world.views.list(bob)).workspaces).toEqual([]);
    expect((await world.views.list(admin)).workspaces).toHaveLength(1);
    expect((await workspaces.get(admin, id)).id).toBe(id);
  });
});

describe('the workspaces of a deleted account', () => {
  it('lose their owner, and those that run are stopped with their home folders kept', async () => {
    const open = await running();
    const stopped = (await create({ start: false })).id;
    const other = (await create({}, bob)).id;
    await world.settled(other);

    expect(await world.workspaces.clearOwners(['alice', 'nobody'])).toBe(2);
    expect(await world.settled(open)).toBe(true);
    const { container, network, volumes } = world.containers.of(open);
    expect(container).toBeUndefined();
    expect(network).toBeUndefined();
    expect(volumes).toHaveLength(1);
    expect((await viewOf(other)).state).toBe('running');

    expect((await world.views.list(alice)).workspaces).toEqual([]);
    const { workspaces } = await world.views.list(admin);
    expect(
      Object.fromEntries(
        workspaces.map(({ id, ownerUserId, state }) => [
          id,
          { ownerUserId, state },
        ]),
      ),
    ).toEqual({
      [open]: { ownerUserId: null, state: 'stopped' },
      [stopped]: { ownerUserId: null, state: 'stopped' },
      [other]: { ownerUserId: 'bob', state: 'running' },
    });
    // Asking again, as web does after a lost answer, finds nothing left to do.
    expect(await world.workspaces.clearOwners(['alice'])).toBe(0);
  });

  it('end their start', async () => {
    world.images.hold = new Promise(() => undefined);
    const { id } = await create();
    while (world.images.pulled.length === 0) await new Promise(setImmediate);
    await world.workspaces.clearOwners(['alice']);
    expect(await viewOf(id)).toMatchObject({
      ownerUserId: null,
      state: 'stopped',
    });
    expect(world.containers.calls).not.toContain('create container');
  });

  it('are stopped later when the engine is silent', async () => {
    const id = await running();
    world.containers.silent = true;
    expect(await world.workspaces.clearOwners(['alice'])).toBe(1);
    expect(await world.settled(id)).toBe(false);
    expect((await viewOf(id)).state).toBe('unknown');

    world.containers.silent = false;
    await world.watch.check();
    expect(world.containers.of(id).container).toBeUndefined();
    expect(await rowOf(id)).toMatchObject({
      ownerUserId: null,
      desiredState: 'stopped',
      reservation: null,
    });
  });

  it('are stopped after a restart that came first', async () => {
    const id = await running();
    // Rebroid ends after it saved the change and before it asked the engine.
    await world.rows.clearOwners(['alice']);
    await world.startProcess().watch.check();
    expect(world.containers.of(id).container).toBeUndefined();
    expect((await rowOf(id)).desiredState).toBe('stopped');
  });
});

it('shows what should run as unknown while the engine is silent', async () => {
  await running();
  await create({ start: false });
  world.containers.silent = true;
  const { workspaces, unavailable } = await world.views.list(alice);
  expect(unavailable).toBe('container_engine_unavailable');
  expect(workspaces.map(({ state }) => state)).toEqual(['unknown', 'stopped']);
});

describe('on a full disk', () => {
  it('refuses to create or start a workspace, and still stops and removes one', async () => {
    const stopped = await create({ start: false });
    const id = await running();
    world.disk.full = true;

    await expect(create()).rejects.toEqual(diskLowRefusal);
    await expect(create({ start: false })).rejects.toEqual(diskLowRefusal);
    await expect(
      world.workspaces.start(alice, undefined, stopped.id),
    ).rejects.toEqual(diskLowRefusal);
    expect(await world.rows.list()).toHaveLength(2);
    expect(await rowOf(stopped.id)).toMatchObject({
      desiredState: 'stopped',
      reservation: null,
    });
    // One that runs is only answered.
    await expect(
      world.workspaces.start(alice, undefined, id),
    ).resolves.toMatchObject({ state: 'running' });

    await world.workspaces.stop(alice, id);
    expect(await viewOf(id)).toMatchObject({ state: 'stopped' });
    await world.workspaces.remove(alice, id, { deleteHome: true });
    expect(await world.settled(id)).toBe(true);
    expect(await world.rows.find(id)).toBeNull();
  });
});
