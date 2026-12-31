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

const signal = new AbortController().signal;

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

/** Every way a workspace stops. */
const stops: [string, (id: string) => Promise<unknown>][] = [
  [
    'its owner stops it',
    async (id) => {
      await world.workspaces.stop(alice, id);
      await world.settled(id);
    },
  ],
  [
    'nobody watches it',
    async (id) => world.workspaces.stopIdle((await world.rows.find(id))!),
  ],
  ['the firewall is turned off', (id) => world.workspaces.stopUnprotected(id)],
  ['the feature is turned off', () => world.shutdown.teardown(2, signal)],
  [
    'its account is deleted',
    async (id) => {
      await world.workspaces.clearOwners(['alice']);
      await world.settled(id);
    },
  ],
  [
    'the container stops by itself',
    async (id) => {
      world.containers.of(id).container!.running = false;
      await world.watch.check();
    },
  ],
  [
    'Rebroid restarts during a change',
    async (id) => {
      await world.rows.claim((await world.rows.find(id))!);
      await world.startProcess().watch.check();
    },
  ],
];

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

it.each<[WorkspaceHomeMode, boolean | undefined, boolean]>([
  ['kept', undefined, true],
  ['kept', true, true],
  ['kept', false, false],
  ['temporary', true, false],
])(
  'makes a container that keeps files unless the template or the user says no: %s, asked %s',
  async (home, keepHome, keepsHome) => {
    const templateId = await world.addTemplate({ home });
    const workspace = await world.create(alice, { templateId, keepHome });
    expect(workspace.keepsHome).toBe(keepsHome);
    await world.settled(workspace.id);
  },
);

describe('a clean run of a workspace that keeps its home', () => {
  const [kept, temp] = [
    (id: string) => `rebroid-workspace-home-${id}`,
    (id: string) => `rebroid-workspace-temp-${id}`,
  ];
  const runningClean = async () => {
    const id = await running('kept');
    await world.workspaces.stop(alice, id);
    await world.settled(id);
    await world.workspaces.start(alice, undefined, id, { clean: true });
    expect(await world.settled(id)).toBe(true);
    return id;
  };

  it.each(stops)(
    'loses its files and leaves the saved ones when %s',
    async (_what, stop) => {
      const id = await runningClean();
      expect(new Set(homesOf(id))).toEqual(new Set([kept(id), temp(id)]));
      expect(await world.workspaces.get(alice, id)).toMatchObject({
        keepsHome: true,
        cleanRun: true,
      });
      await stop(id);
      expect(homesOf(id)).toEqual([kept(id)]);
      expect(await world.rows.find(id)).toMatchObject({
        cleanRun: false,
        desiredState: 'stopped',
      });
    },
  );

  it('is nothing special for one that keeps no files', async () => {
    const id = await running('temporary');
    await world.workspaces.stop(alice, id);
    await world.settled(id);
    await world.workspaces.start(alice, undefined, id, { clean: true });
    expect(await world.settled(id)).toBe(true);
    expect((await world.rows.find(id))?.cleanRun).toBe(false);
  });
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
