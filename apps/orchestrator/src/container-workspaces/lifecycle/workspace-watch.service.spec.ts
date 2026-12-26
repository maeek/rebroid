import { Logger } from '@nestjs/common';
import type { TemplateChanges } from '../testing/template-request';
import {
  admin,
  alice,
  bob,
  openWorkspaceWorld,
  type WorkspaceSettings,
  type WorkspaceWorld,
} from '../testing/workspace-world';

const minute = 60_000;
const startedAt = new Date('2026-12-01T12:00:00.000Z').getTime();

let world: WorkspaceWorld;

beforeAll(() => {
  Logger.overrideLogger(false);
});
beforeEach(() => {
  jest.useFakeTimers({
    now: startedAt,
    doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'],
  });
});
afterEach(async () => {
  jest.useRealTimers();
  await world.close();
});

const open = async (settings: Partial<WorkspaceSettings> = {}) => {
  world = await openWorkspaceWorld(settings);
};
/** A workspace that runs, with only what happens next in `calls`. */
const running = async (template?: TemplateChanges) => {
  const { id } = await world.create(
    alice,
    template && { templateId: await world.addTemplate(template) },
  );
  expect(await world.settled(id)).toBe(true);
  world.containers.calls.length = 0;
  return id;
};
const viewOf = async (id: string) => {
  await world.settled(id);
  return world.workspaces.get(admin, id);
};

describe('comparing the workspaces with the engine', () => {
  it('changes nothing while they agree', async () => {
    await open();
    await running();
    await world.watch.check();
    expect(world.containers.calls).toEqual([]);
  });

  it('says that a container stopped by itself, and frees its place', async () => {
    await open({ maxOpen: 1 });
    const id = await running();
    world.containers.of(id).container!.running = false;
    await world.watch.check();
    expect(await viewOf(id)).toMatchObject({
      state: 'stopped',
      problem: { code: 'workspace_not_running' },
    });
    await running();
  });

  it('stops a container that something else started', async () => {
    await open();
    const id = await running();
    await world.workspaces.stop(alice, id);
    await world.settled(id);
    world.containers.of(id).container!.running = true;
    await world.watch.check();
    expect(world.containers.of(id).container!.running).toBe(false);
    expect((await viewOf(id)).problem).toBeNull();
  });

  it('stops one that took the place of the container of the last start', async () => {
    await open();
    const id = await running();
    world.containers.of(id).container!.id = 'another';
    await world.watch.check();
    expect(world.containers.of(id).container!.running).toBe(false);
    expect((await viewOf(id)).state).toBe('stopped');
  });

  it('stops and removes nothing while the engine is silent', async () => {
    await open();
    const id = await running();
    world.containers.silent = true;
    await world.watch.check();
    world.containers.silent = false;
    expect(world.containers.calls).toEqual([]);
    expect((await viewOf(id)).state).toBe('running');
  });

  it('removes a container whose workspace is gone, and leaves its home folder', async () => {
    await open();
    const id = await running();
    await world.db.query('DELETE FROM container_workspaces');
    await world.watch.check();
    const { container, network, volumes } = world.containers.of(id);
    expect(container).toBeUndefined();
    expect(network).toBeUndefined();
    expect(volumes).toHaveLength(1);
  });

  it('goes on with the others when such a container cannot be removed', async () => {
    await open();
    const gone = await running();
    const stopped = await running();
    await world.db.query('DELETE FROM container_workspaces WHERE id = ?', [
      gone,
    ]);
    world.containers.of(stopped).container!.running = false;
    world.containers.before = (call) => {
      if (call === 'remove container') throw new Error('The engine refused.');
    };
    await world.watch.check();
    expect(world.containers.of(gone).container).toBeDefined();
    expect(await world.rows.find(stopped)).toMatchObject({
      desiredState: 'stopped',
    });
  });
});

it('removes the home folder of a workspace that is gone when it was not kept', async () => {
  await open();
  const id = await running({ home: 'temporary' });
  expect(world.containers.of(id).volumes).toHaveLength(1);
  await world.db.query('DELETE FROM container_workspaces');
  await world.watch.check();
  expect(world.containers.of(id).volumes).toEqual([]);
});

describe('after a restart of Rebroid', () => {
  it('goes on with the workspaces that run', async () => {
    await open();
    const id = await running();
    const next = world.startProcess();
    expect((await next.workspaces.get(alice, id)).state).toBe('running');
    await next.watch.check();
    expect(world.containers.calls).toEqual([]);
  });

  it.each([
    ['create volume', 0],
    ['start container', 1],
    ['apply policy', 1],
  ])(
    'removes what is left of a start that was cut off at: %s',
    async (step, volumesLeft) => {
      await open();
      let reached = () => undefined as void;
      const cutOff = new Promise<void>((resolve) => (reached = resolve));
      const hang = () => {
        reached();
        return new Promise<never>(() => undefined);
      };
      world.containers.before = (call) => (call === step ? hang() : undefined);
      if (step === 'apply policy')
        jest.spyOn(world.firewall, 'apply').mockImplementation(hang);
      const { id } = await world.create();
      await cutOff;

      const next = world.startProcess();
      expect((await next.workspaces.get(alice, id)).state).toBe('unknown');
      await next.watch.check();
      expect((await next.workspaces.get(alice, id)).state).toBe('stopped');
      const { container, network, volumes } = world.containers.of(id);
      expect(container).toBeUndefined();
      expect(network).toBeUndefined();
      expect(volumes).toHaveLength(volumesLeft);
    },
  );

  it('finishes a stop that was cut off', async () => {
    await open();
    const id = await running();
    const stop = jest
      .spyOn(world.containers, 'stop')
      .mockReturnValueOnce(new Promise(() => undefined));
    await world.workspaces.stop(alice, id);
    while (stop.mock.calls.length === 0) await new Promise(setImmediate);

    const next = world.startProcess();
    await next.watch.check();
    expect(world.containers.of(id).container).toBeUndefined();
    expect((await next.workspaces.get(alice, id)).state).toBe('stopped');
  });
});

describe('a workspace without a firewall', () => {
  it('is stopped after a restart when the firewall was turned off', async () => {
    await open();
    const id = await running();
    world.setFeature('feature.firewall', false);
    const next = world.startProcess();
    await next.watch.check();
    expect(world.containers.of(id).container!.running).toBe(false);
    expect(await next.workspaces.get(alice, id)).toMatchObject({
      state: 'stopped',
      problem: { code: 'workspace_needs_firewall' },
    });
  });

  it('is stopped once the engine answers again', async () => {
    await open();
    const id = await running();
    world.setFeature('feature.firewall', false);
    world.containers.silent = true;
    await world.watch.check();
    expect(world.containers.of(id).container!.running).toBe(true);
    world.containers.silent = false;
    await world.watch.check();
    expect((await viewOf(id)).state).toBe('stopped');
  });

  it('runs on while the firewall service is only missing', async () => {
    await open();
    const id = await running();
    world.setMissing('feature.firewall', true);
    await world.startProcess().watch.check();
    expect(world.containers.calls).toEqual([]);
    expect((await viewOf(id)).state).toBe('running');
  });

  it('runs on where the deployment opens the local network', async () => {
    await open({ allowLan: true });
    const id = await running();
    world.setFeature('feature.firewall', false);
    await world.watch.check();
    expect((await viewOf(id)).state).toBe('running');
  });
});

it('stops only a workspace that needs the firewall where the deployment opens the local network', async () => {
  await open({ allowLan: true });
  const plain = await running();
  const limited = await running({
    settings: { network: { internet: false } },
  });
  world.setFeature('feature.firewall', false);
  await world.startProcess().watch.check();
  expect(world.containers.of(limited).container!.running).toBe(false);
  expect(world.containers.of(plain).container!.running).toBe(true);
});

describe('a workspace that nobody watches', () => {
  it('stops after the time of its template, or never', async () => {
    await open({ idleMinutes: 60 });
    const soon = await running({ settings: { idleMinutes: 10 } });
    const never = await running({ settings: { idleMinutes: 0 } });
    jest.setSystemTime(startedAt + 5 * minute);
    await world.watch.check();
    expect((await viewOf(soon)).stopsAt).toBe('2026-12-01T12:10:00.000Z');
    jest.setSystemTime(startedAt + 10 * minute);
    await world.watch.check();
    expect((await viewOf(soon)).state).toBe('stopped');

    jest.setSystemTime(startedAt + 100_000 * minute);
    await world.watch.check();
    expect(await viewOf(never)).toMatchObject({
      state: 'running',
      stopsAt: null,
    });
  });

  it('has a limit of its own, which no start changes, until it is taken back', async () => {
    await open({ idleMinutes: 60 });
    const id = await running({ settings: { idleMinutes: 10 } });
    expect((await viewOf(id)).idleLimit).toEqual({
      minutes: 10,
      inheritedMinutes: 10,
      own: false,
    });
    const setTo = (minutes: number | null) =>
      world.workspaces.setIdleLimit(alice, id, { minutes });

    jest.setSystemTime(startedAt + 5 * minute);
    await world.watch.check();
    expect((await viewOf(id)).stopsAt).not.toBeNull();
    expect(await setTo(0)).toMatchObject({
      idleLimit: { minutes: null, inheritedMinutes: 10, own: true },
      stopsAt: null,
    });
    jest.setSystemTime(startedAt + 100_000 * minute);
    await world.watch.check();
    expect((await viewOf(id)).state).toBe('running');

    await world.workspaces.stop(alice, id);
    await world.settled(id);
    await world.workspaces.start(alice, undefined, id);
    await world.settled(id);
    expect((await viewOf(id)).idleLimit.own).toBe(true);

    expect((await setTo(null)).idleLimit).toEqual({
      minutes: 10,
      inheritedMinutes: 10,
      own: false,
    });
    await expect(
      world.workspaces.setIdleLimit(bob, id, { minutes: 0 }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('stops after the time of its template where the deployment sets none', async () => {
    await open({ idleMinutes: 0 });
    const id = await running({ settings: { idleMinutes: 10 } });
    for (const minutes of [5, 10]) {
      jest.setSystemTime(startedAt + minutes * minute);
      await world.watch.check();
    }
    expect((await viewOf(id)).state).toBe('stopped');
  });

  it('is announced 5 minutes before it stops', async () => {
    await open({ idleMinutes: 60 });
    const id = await running();
    const told: (string | null)[] = [];
    world.changes.subscribe((change) => {
      if (change.kind === 'changed') told.push(change.workspace.stopsAt);
    });

    jest.setSystemTime(startedAt + 54 * minute);
    await world.watch.check();
    expect((await viewOf(id)).stopsAt).toBeNull();

    jest.setSystemTime(startedAt + 55 * minute);
    await world.watch.check();
    expect(told.at(-1)).toBe('2026-12-01T13:00:00.000Z');
    expect((await viewOf(id)).state).toBe('running');

    jest.setSystemTime(startedAt + 60 * minute);
    await world.watch.check();
    expect(await viewOf(id)).toMatchObject({ state: 'stopped', stopsAt: null });
    expect(world.containers.calls).toEqual(['stop container within 10 s']);
  });

  it('keeps running once somebody watches it again', async () => {
    await open({ idleMinutes: 60 });
    const id = await running();
    jest.setSystemTime(startedAt + 56 * minute);
    await world.watch.check();
    await world.workspaces.markViewed(id);
    expect((await viewOf(id)).stopsAt).toBeNull();
    jest.setSystemTime(startedAt + 61 * minute);
    await world.watch.check();
    expect((await viewOf(id)).state).toBe('running');
  });

  it('is not announced while somebody watches, also where the time is short', async () => {
    await open({ idleMinutes: 4 });
    const id = await running();
    jest.setSystemTime(startedAt + minute);
    await world.watch.check();
    expect((await viewOf(id)).stopsAt).toBeNull();

    jest.setSystemTime(startedAt + 2 * minute);
    await world.watch.check();
    expect((await viewOf(id)).stopsAt).toBe('2026-12-01T12:04:00.000Z');
  });

  it('is still announced first when Rebroid was away at the time', async () => {
    await open({ idleMinutes: 60 });
    const id = await running();
    jest.setSystemTime(startedAt + 600 * minute);
    const next = world.startProcess();
    await next.watch.check();
    const { state, stopsAt } = await next.workspaces.get(alice, id);
    expect(state).toBe('running');
    expect(stopsAt).toBe('2026-12-01T22:05:00.000Z');
  });

  it('runs on where the deployment sets no time', async () => {
    await open({ idleMinutes: 0 });
    const id = await running();
    jest.setSystemTime(startedAt + 100_000 * minute);
    await world.watch.check();
    expect(await viewOf(id)).toMatchObject({ state: 'running', stopsAt: null });
  });
});

it('looks only while the feature is on, the first time at once', async () => {
  await open();
  world.setFeature('feature.container-workspaces', false);
  const check = jest.spyOn(world.watch, 'check').mockResolvedValue();
  world.watch.onApplicationBootstrap();
  jest.advanceTimersByTime(5 * minute);
  expect(check).not.toHaveBeenCalled();

  world.setFeature('feature.container-workspaces', true);
  expect(check).toHaveBeenCalledTimes(1);
  jest.advanceTimersByTime(minute);
  expect(check).toHaveBeenCalledTimes(3);

  world.setFeature('feature.container-workspaces', false);
  jest.advanceTimersByTime(5 * minute);
  world.watch.onModuleDestroy();
  world.setFeature('feature.container-workspaces', true);
  expect(check).toHaveBeenCalledTimes(3);
});

/** The port keeps an owner to the resources with the labels of this installation. */
it('asks the engine for changes only by the owner of a workspace', async () => {
  await open();
  const spies = [
    jest.spyOn(world.containers, 'start'),
    jest.spyOn(world.containers, 'stop'),
    jest.spyOn(world.containers, 'remove'),
    jest.spyOn(world.containers, 'createNetwork'),
    jest.spyOn(world.containers, 'removeNetwork'),
    jest.spyOn(world.containers, 'createVolume'),
    jest.spyOn(world.containers, 'removeVolume'),
  ];
  const create = jest.spyOn(world.containers, 'create');
  const list = jest.spyOn(world.containers, 'list');
  const id = await running();
  await world.workspaces.stop(alice, id);
  await world.settled(id);
  await world.watch.check();
  await world.workspaces.remove(alice, id, { deleteHome: true });
  await world.settled(id);

  const owner = { kind: 'container-workspace', id };
  for (const { mock } of spies) {
    expect(mock.calls.length).toBeGreaterThan(0);
    for (const [asked] of mock.calls) expect(asked).toEqual(owner);
  }
  expect(create.mock.calls.map(([spec]) => spec.owner)).toEqual([owner]);
  expect(list).toHaveBeenCalledWith('container-workspace');
});
