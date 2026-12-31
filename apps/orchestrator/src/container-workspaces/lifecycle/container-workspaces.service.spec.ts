import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  beforeAll,
  vi,
} from 'vitest';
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

vi.mock('node:timers/promises', () => ({
  setTimeout: vi.fn().mockResolvedValue(undefined),
}));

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
const create = (dto: Partial<CreateContainerWorkspace> = {}, caller = alice) =>
  world.create(caller, dto);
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
});

describe('the network of a workspace', () => {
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
    for (let made = 0; made < 16; made += 1) await world.addStopped();
    await expect(create()).rejects.toMatchObject({
      response: { code: 'workspace_network_unavailable' },
    });
  });
});

describe('a start that fails', () => {
  it('runs nothing whose policy could not be applied', async () => {
    world.firewall.answer = { status: 'error', message: 'No rules.' };
    const { id } = await create();
    expect(await viewOf(id)).toMatchObject({
      state: 'stopped',
      problem: { code: 'workspace_needs_firewall' },
    });
    expect(world.containers.of(id).container).toBeUndefined();
  });
});

describe('starting and stopping', () => {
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
    const id = await world.addStopped();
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
    const stopped = await world.addStopped();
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
});

it('shows what should run as unknown while the engine is silent', async () => {
  await running();
  await world.addStopped();
  world.containers.silent = true;
  const { workspaces, unavailable } = await world.views.list(alice);
  expect(unavailable).toBe('container_engine_unavailable');
  expect(workspaces.map(({ state }) => state)).toEqual(['unknown', 'stopped']);
});

describe('on a full disk', () => {
  it('refuses to create or start a workspace, and still stops and removes one', async () => {
    const stopped = await world.addStopped();
    const id = await running();
    world.disk.full = true;

    await expect(create()).rejects.toEqual(diskLowRefusal);
    await expect(
      world.workspaces.start(alice, undefined, stopped),
    ).rejects.toEqual(diskLowRefusal);
    expect(await world.rows.list()).toHaveLength(2);
    expect(await rowOf(stopped)).toMatchObject({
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
