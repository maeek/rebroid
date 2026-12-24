import { Logger } from '@nestjs/common';
import type { ContainerWorkspaceEvent } from '@rebroid/core/contracts/container-workspaces';
import {
  admin,
  alice,
  bob,
  openWorkspaceWorld,
  type WorkspaceWorld,
} from '../testing/workspace-world';
import { ContainerWorkspaceFeed } from './container-workspace-feed';

let world: WorkspaceWorld;

beforeAll(() => {
  Logger.overrideLogger(false);
});
beforeEach(async () => {
  world = await openWorkspaceWorld();
});
afterEach(() => world.close());

const create = async (caller = alice) => {
  const { id } = await world.workspaces.create(caller, undefined, {
    name: 'Work',
    imageId: 'browser',
    start: false,
  });
  // The one the creation sent has gone out by then.
  await world.changes.publish(id);
  return id;
};
/** What a tab of the account hears, as kind and workspace. */
const listen = async (caller: typeof alice) => {
  const feed = new ContainerWorkspaceFeed(world.changes, world.views);
  const events: ContainerWorkspaceEvent[] = [];
  const close = feed.open(
    { ...caller, feeds: ['feature.container-workspaces'] },
    (event) => events.push(event as ContainerWorkspaceEvent),
  );
  while (events.length === 0) await new Promise(setImmediate);
  return { events, close };
};

it('sends the account what it owns, and then each change', async () => {
  const own = await create();
  const foreign = await create(bob);
  const { events, close } = await listen(alice);
  expect(events).toMatchObject([
    { kind: 'container-workspaces', workspaces: [{ id: own }] },
  ]);

  await world.changes.publish(foreign);
  await world.changes.publish(own);
  expect(events.slice(1)).toMatchObject([
    { kind: 'container-workspace', workspace: { id: own, state: 'stopped' } },
  ]);

  await world.workspaces.remove(bob, foreign, { deleteHome: true });
  await world.settled(foreign);
  await world.workspaces.remove(alice, own, { deleteHome: true });
  await world.settled(own);
  await world.changes.publish(own);
  expect(JSON.stringify(events)).not.toContain(foreign);
  expect(events.at(-1)).toEqual({
    kind: 'container-workspace-removed',
    id: own,
  });

  const heard = events.length;
  close();
  await world.changes.publish(await create());
  expect(events).toHaveLength(heard);
});

it('sends an administrator the workspaces of everyone', async () => {
  const ids = [await create(), await create(bob)];
  const { events } = await listen(admin);
  const [first] = events;
  expect(
    first.kind === 'container-workspaces' &&
      first.workspaces.map(({ id }) => id).sort(),
  ).toEqual(ids.sort());
});

it('says why it cannot tell which run while the engine is silent', async () => {
  await create();
  world.containers.silent = true;
  const { events } = await listen(alice);
  expect(events[0]).toMatchObject({
    kind: 'container-workspaces',
    unavailable: 'container_engine_unavailable',
  });
});

it('begins with a list that has a change made while it was read', async () => {
  await create();
  const list = world.views.list.bind(world.views);
  jest.spyOn(world.views, 'list').mockImplementationOnce(async (caller) => {
    const stale = await list(caller);
    await world.changes.publish(await create());
    return stale;
  });
  const { events } = await listen(alice);
  expect(events).toHaveLength(1);
  const [first] = events;
  expect(
    first.kind === 'container-workspaces' && first.workspaces,
  ).toHaveLength(2);
});
