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
import type { WorkspaceHomeMode } from '@rebroid/core/contracts/container-workspace-values';
import {
  alice,
  bob,
  openWorkspaceWorld,
  type WorkspaceWorld,
} from '../testing/workspace-world';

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

const create = async (home: WorkspaceHomeMode) => {
  const templateId = await world.addTemplate({ home });
  return (await world.create(alice, { templateId })).id;
};
const running = async (home: WorkspaceHomeMode) => {
  const id = await create(home);
  expect(await world.settled(id)).toBe(true);
  return id;
};
const homesOf = (id: string) => world.containers.of(id).volumes;

it('tries again when a home that is not kept could not be removed', async () => {
  const id = await running('temporary');
  world.containers.before = (call) => {
    if (call === 'remove volume') throw new Error('The engine refused.');
  };
  await world.workspaces.stop(alice, id);
  expect(await world.settled(id)).toBe(false);
  expect(homesOf(id)).toHaveLength(1);
  // It counts as running until its home is gone.
  expect((await world.rows.find(id))?.desiredState).toBe('running');

  world.containers.before = () => undefined;
  await world.watch.check();
  expect(homesOf(id)).toEqual([]);
  expect((await world.rows.find(id))?.desiredState).toBe('stopped');
});

describe('a reset of the saved files', () => {
  it('is refused while the workspace runs, and to others', async () => {
    const id = await running('kept');
    await expect(world.workspaces.resetHome(alice, id)).rejects.toMatchObject({
      status: 409,
    });
    await expect(world.workspaces.resetHome(bob, id)).rejects.toMatchObject({
      status: 404,
    });
    expect(homesOf(id)).toHaveLength(1);
  });

  it('says that it failed', async () => {
    const id = await running('kept');
    await world.workspaces.stop(alice, id);
    await world.settled(id);
    world.containers.before = (call) => {
      if (call === 'remove volume') throw new Error('The engine refused.');
    };
    await expect(world.workspaces.resetHome(alice, id)).rejects.toMatchObject({
      status: 502,
    });
    expect(await world.rows.find(id)).toMatchObject({
      desiredState: 'stopped',
      reservation: null,
    });
  });
});
