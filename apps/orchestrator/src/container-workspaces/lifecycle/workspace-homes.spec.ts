import { Logger } from '@nestjs/common';
import type { WorkspaceHomeMode } from '@rebroid/core/contracts/container-workspace-values';
import {
  admin,
  alice,
  openWorkspaceWorld,
  type WorkspaceWorld,
} from '../testing/workspace-world';

jest.mock('node:timers/promises', () => ({
  setTimeout: jest.fn().mockResolvedValue(undefined),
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

describe.each(stops)('when %s', (_what, stop) => {
  it('a home that is not kept goes with the container', async () => {
    const id = await running('temporary');
    expect(homesOf(id)).toEqual([`rebroid-workspace-temp-${id}`]);
    await stop(id);
    expect(world.containers.of(id)).toEqual({
      container: undefined,
      network: undefined,
      volumes: [],
    });
    expect(await world.rows.find(id)).toMatchObject({
      desiredState: 'stopped',
      containerId: null,
      reservation: null,
    });
  });

  it('a home that is kept stays', async () => {
    const id = await running('kept');
    await stop(id);
    expect(homesOf(id)).toEqual([`rebroid-workspace-home-${id}`]);
    expect((await world.rows.find(id))?.desiredState).toBe('stopped');
  });
});

describe('a start that fails', () => {
  it.each(['create container', 'start container'])(
    'leaves no home that is not kept, and one that is: %s',
    async (step) => {
      world.containers.before = (call) => {
        if (call === step) throw new Error('The engine refused.');
      };
      const [temporary, kept] = [
        await create('temporary'),
        await create('kept'),
      ];
      expect(await world.settled(temporary)).toBe(false);
      expect(await world.settled(kept)).toBe(false);
      expect(homesOf(temporary)).toEqual([]);
      expect(homesOf(kept)).toHaveLength(1);
    },
  );
});

it('starts with a new home each time when it is not kept', async () => {
  const id = await running('temporary');
  // Something put it back since the stop.
  await world.workspaces.stop(alice, id);
  await world.settled(id);
  const { homeVolume } = (await world.rows.find(id))!;
  world.containers.volumes.add(homeVolume);
  world.containers.calls.length = 0;
  await world.workspaces.start(alice, undefined, id);
  expect(await world.settled(id)).toBe(true);
  const { calls } = world.containers;
  expect(calls.indexOf('remove volume')).toBeGreaterThan(-1);
  expect(calls.indexOf('remove volume')).toBeLessThan(
    calls.indexOf('create volume'),
  );
});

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

it('deletes a home that is not kept also when the request leaves the home', async () => {
  const id = await running('temporary');
  await world.workspaces.remove(alice, id, { deleteHome: false });
  expect(await world.settled(id)).toBe(true);
  expect(homesOf(id)).toEqual([]);
});

it.each<[WorkspaceHomeMode, boolean | undefined, boolean]>([
  ['user-choice', undefined, true],
  ['user-choice', true, true],
  ['user-choice', false, false],
  ['kept', false, true],
  ['temporary', true, false],
])(
  'lets the user decide only where the template does: %s, asked %s',
  async (home, keepHome, keepsHome) => {
    const templateId = await world.addTemplate({ home });
    const workspace = await world.create(alice, { templateId, keepHome });
    expect(workspace.keepsHome).toBe(keepsHome);
    await world.settled(workspace.id);
  },
);

it('keeps a home although the template no longer does', async () => {
  const id = await running('kept');
  const { templateId } = (await world.rows.find(id))!;
  await world.db.query(
    `UPDATE container_workspace_templates SET home = 'temporary' WHERE id = ?`,
    [templateId],
  );
  for (const action of ['stop', 'start', 'stop'] as const) {
    if (action === 'stop') await world.workspaces.stop(alice, id);
    else await world.workspaces.start(alice, undefined, id);
    expect(await world.settled(id)).toBe(true);
  }
  expect(homesOf(id)).toEqual([`rebroid-workspace-home-${id}`]);
  expect((await world.workspaces.get(admin, id)).keepsHome).toBe(true);
});
