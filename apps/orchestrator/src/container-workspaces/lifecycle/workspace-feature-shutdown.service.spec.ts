import { Logger } from '@nestjs/common';
import type { FeatureShutdownHandler } from '../../feature-flags/contracts/feature-shutdown-handler';
import {
  admin,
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

it('registers for its own feature and the firewall, and goes with its module', () => {
  const unregister = jest.fn();
  const register = jest
    .spyOn(world.features, 'registerShutdownHandler')
    .mockReturnValue(unregister);
  world.shutdown.onModuleInit();
  expect(register.mock.calls.map(([{ feature }]) => feature)).toEqual([
    'feature.container-workspaces',
    'feature.firewall',
  ]);
  world.shutdown.onModuleDestroy();
  expect(unregister).toHaveBeenCalledTimes(2);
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

describe('turning the firewall off', () => {
  /** What the feature flags call after the firewall was turned off. */
  const firewallHandler = () => {
    const handlers: FeatureShutdownHandler[] = [];
    jest
      .spyOn(world.features, 'registerShutdownHandler')
      .mockImplementation((handler) => {
        handlers.push(handler);
        return () => undefined;
      });
    world.shutdown.onModuleInit();
    return handlers.find(({ feature }) => feature === 'feature.firewall');
  };
  const viewOf = (id: string) => world.workspaces.get(admin, id);

  it('stops what runs, and says why', async () => {
    const ids = [await running(), await running(bob)];
    const stopped = await create(alice, false);
    const handler = firewallHandler()!;
    await expect(handler.impact()).resolves.toEqual([
      { kind: 'container-workspace', count: 2 },
    ]);
    world.setFeature('feature.firewall', false);
    await handler.teardown(2, signal);
    for (const id of ids) {
      expect(world.containers.of(id).container?.running).toBe(false);
      expect(await viewOf(id)).toMatchObject({
        state: 'stopped',
        problem: {
          code: 'workspace_needs_firewall',
          message: expect.stringContaining('was turned off'),
        },
      });
    }
    expect((await viewOf(stopped)).problem).toBeNull();
  });

  it('ends a start that is still going on, and says why', async () => {
    world.images.hold = new Promise(() => undefined);
    const id = await create();
    while (world.images.pulled.length === 0) await new Promise(setImmediate);
    world.setFeature('feature.firewall', false);
    await firewallHandler()!.teardown(2, signal);
    expect(await viewOf(id)).toMatchObject({
      state: 'stopped',
      problem: { code: 'workspace_needs_firewall' },
    });
    expect(world.containers.calls).not.toContain('create container');
  });

  it('leaves a stop that its owner asked for as it is', async () => {
    const id = await running();
    let stopNow = () => undefined as void;
    const held = new Promise<void>((resolve) => (stopNow = resolve));
    world.containers.before = (call) =>
      call.startsWith('stop') ? held : undefined;
    await world.workspaces.stop(alice, id);
    const done = firewallHandler()!.teardown(2, signal);
    stopNow();
    await done;
    expect(await viewOf(id)).toMatchObject({ state: 'stopped', problem: null });
  });

  it('fails while the engine is silent, so that it is tried again', async () => {
    const id = await running();
    const handler = firewallHandler()!;
    world.setFeature('feature.firewall', false);
    world.containers.silent = true;
    await expect(handler.teardown(2, signal)).rejects.toMatchObject({
      status: 503,
      response: { code: 'container_engine_unavailable' },
    });
    world.containers.silent = false;
    await handler.teardown(2, signal);
    expect((await viewOf(id)).state).toBe('stopped');
  });

  it('stops nothing where the deployment opens the local network', async () => {
    await world.close();
    world = await openWorkspaceWorld({ allowLan: true });
    expect(firewallHandler()).toBeUndefined();
  });
});

it('ends when the feature is turned on again', async () => {
  await running();
  const controller = new AbortController();
  controller.abort();
  await expect(world.shutdown.teardown(2, controller.signal)).rejects.toThrow();
  expect(world.containers.containers.size).toBe(1);
});
