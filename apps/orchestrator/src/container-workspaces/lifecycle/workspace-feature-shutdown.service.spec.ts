import { Logger } from '@nestjs/common';
import type { FeatureShutdownHandler } from '../../feature-flags/contracts/feature-shutdown-handler';
import {
  alice,
  bob,
  openWorkspaceWorld,
  type WorkspaceWorld,
} from '../testing/workspace-world';

let world: WorkspaceWorld;
const signal = new AbortController().signal;

beforeAll(() => {
  Logger.overrideLogger(false);
});
beforeEach(async () => {
  world = await openWorkspaceWorld();
});
afterEach(() => world.close());

const create = async (caller = alice, start = true) => {
  const { id } = await world.workspaces.create(caller, undefined, {
    name: 'Work',
    imageId: 'browser',
    start,
  });
  return id;
};
const running = async (caller = alice) => {
  const id = await create(caller);
  expect(await world.settled(id)).toBe(true);
  return id;
};

it('registers for its own feature and goes with its module', () => {
  const unregister = jest.fn();
  const register = jest
    .spyOn(world.features, 'registerShutdownHandler')
    .mockReturnValue(unregister);
  world.shutdown.onModuleInit();
  const [handler] = register.mock.calls[0] as [FeatureShutdownHandler];
  expect(handler.feature).toBe('feature.container-workspaces');
  world.shutdown.onModuleDestroy();
  expect(unregister).toHaveBeenCalledTimes(1);
});

it('stops the workspaces of every account and keeps them with their home folders', async () => {
  const ids = [await running(), await running(bob)];
  await create(alice, false);
  await expect(world.shutdown.impact()).resolves.toEqual([
    { kind: 'container-workspace', count: 2 },
  ]);
  world.setFeature('feature.container-workspaces', false);

  await world.shutdown.teardown(2, signal);
  for (const id of ids) {
    const { container, network, volumes } = world.containers.of(id);
    expect(container).toBeUndefined();
    expect(network).toBeUndefined();
    expect(volumes).toHaveLength(1);
  }
  expect(await world.rows.list()).toHaveLength(3);
  expect(await world.shutdown.impact()).toEqual([
    { kind: 'container-workspace', count: 0 },
  ]);

  // It runs again after a restart.
  world.containers.calls.length = 0;
  await world.shutdown.teardown(2, signal);
  expect(world.containers.calls).toEqual([]);
});

it('ends a start that is still going on', async () => {
  world.images.hold = new Promise(() => undefined);
  const id = await create();
  while (world.images.pulled.length === 0) await new Promise(setImmediate);
  await world.shutdown.teardown(2, signal);
  expect(await world.rows.find(id)).toMatchObject({
    desiredState: 'stopped',
    reservation: null,
  });
  expect(world.containers.calls).not.toContain('create container');
});

it('goes on with the others when one cannot be stopped, and then fails', async () => {
  const stuck = await running();
  const other = await running(bob);
  world.containers.before = (call) => {
    if (call !== 'remove container') return;
    world.containers.before = () => undefined;
    throw new Error('The engine refused.');
  };
  await expect(world.shutdown.teardown(2, signal)).rejects.toMatchObject({
    status: 503,
  });
  expect(world.containers.of(stuck).container).toBeDefined();
  expect(world.containers.of(other).container).toBeUndefined();

  await world.shutdown.teardown(2, signal);
  expect(world.containers.of(stuck).container).toBeUndefined();
});

it('ends when the feature is turned on again', async () => {
  await running();
  const controller = new AbortController();
  controller.abort();
  await expect(world.shutdown.teardown(2, controller.signal)).rejects.toThrow();
  expect(world.containers.containers.size).toBe(1);
});
