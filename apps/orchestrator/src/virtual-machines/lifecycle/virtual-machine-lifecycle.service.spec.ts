import {
  LibvirtAdapterError,
  type MachineRef,
} from '@rebroid/libvirt-adapter/contracts';
import { InMemoryLibvirt, seedHosts } from '@rebroid/libvirt-adapter/testing';
import type { Caller } from '../scope/caller';
import {
  keyOf,
  lifecycleMachines as machines,
  openLifecycleWorld,
} from '../testing/lifecycle-world';
import {
  type MachineActionContext,
  type MachineActionHandle,
  type MachineActionJournal,
  type MachineActionRecord,
  MachineUnreadError,
  userContext,
} from './machine-actions';

const [seedA, seedB] = seedHosts(['a', 'b']);

const admin: Caller = { userId: 'admin', scope: 'all' };
const alice: Caller = { userId: 'alice', scope: 'owner' };
const bob: Caller = { userId: 'bob', scope: 'owner' };

const restoreConflict = expect.objectContaining({
  response: expect.objectContaining({ code: 'restore_in_progress' }),
});
const quotaConflict = expect.objectContaining({
  response: expect.objectContaining({
    statusCode: 409,
    code: 'open_machine_quota_exceeded',
  }),
});
const adapterError = (kind: string) =>
  expect.objectContaining({ name: 'LibvirtAdapterError', kind });

const defined = (
  fake: InMemoryLibvirt,
  hostId: string,
  name: string,
): MachineRef => ({
  hostId,
  uuid: fake.defineMachine(hostId, { name }),
});

describe('VirtualMachineLifecycleService', () => {
  let world: Awaited<ReturnType<typeof openLifecycleWorld>>;
  const recorded: string[] = [];
  const handles: { record: MachineActionRecord; outcome?: unknown }[] = [];
  const journal: MachineActionJournal = {
    begin: (record): MachineActionHandle => {
      const entry: { record: MachineActionRecord; outcome?: unknown } = {
        record,
      };
      handles.push(entry);
      recorded.push(`${record.action}:${record.ref.uuid}`);
      return {
        finish: (outcome) => {
          entry.outcome = outcome;
        },
      };
    },
  };

  /** Outside changes reach the read model after its per-object debounce. */
  const settle = async () => {
    await jest.advanceTimersByTimeAsync(400);
    await world.flush();
  };

  beforeEach(async () => {
    jest.useFakeTimers({
      doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
    });
    recorded.length = 0;
    handles.length = 0;
    world = await openLifecycleWorld(
      new InMemoryLibvirt([
        { id: 'a', seed: seedA },
        { id: 'b', seed: seedB },
      ]),
      journal,
    );
  });

  afterEach(async () => {
    await world.close();
    jest.useRealTimers();
  });

  const run = (
    action: Parameters<typeof world.lifecycle.perform>[2],
    ref: MachineRef = machines.web,
    context: MachineActionContext = userContext(admin),
  ) => world.lifecycle.perform(context, ref, action);

  describe('success', () => {
    it('starts a machine and answers with it read again, running', async () => {
      const result = await run('start', machines.db);

      expect(result.machine).toMatchObject({
        uuid: machines.db.uuid,
        state: 'running',
        stateReason: 'booted',
      });
      expect(result.host).toMatchObject({ hostId: 'a', available: true });
      await expect(
        world.model.getMachine(admin, machines.db),
      ).resolves.toMatchObject({ machine: { state: 'running' } });
    });

    it('updates the snapshot at once, without waiting for the machine’s event', async () => {
      await run('force-off', machines.web);

      expect(
        world.model
          .listMachines(admin)
          .machines.find(({ uuid }) => uuid === machines.web.uuid),
      ).toMatchObject({ state: 'shutoff' });
    });

    it.each([
      ['force-off', 'shutoff'],
      ['reboot', 'running'],
      ['reset', 'running'],
      ['pause', 'paused'],
      ['shutdown', 'shutoff'],
    ] as const)('%s leaves a running machine %s', async (action, state) => {
      const result = await run(action);

      expect(result.machine.state).toBe(state);
    });

    it('resumes a paused machine', async () => {
      await run('pause');

      const result = await run('resume');

      expect(result.machine.state).toBe('running');
    });

    it('returns a shutdown as soon as libvirt accepts it, with the machine still running', async () => {
      world.fake.ignoreShutdownRequests('a', machines.web.uuid);

      const result = await run('shutdown');

      expect(result.machine.state).toBe('running');
    });

    it('sets autostart and answers with the machine read again', async () => {
      const on = await world.lifecycle.setAutostart(
        userContext(admin),
        machines.db,
        true,
      );
      const off = await world.lifecycle.setAutostart(
        userContext(admin),
        machines.db,
        false,
      );

      expect(on.machine.autostart).toBe(true);
      expect(off.machine.autostart).toBe(false);
    });

    it('accepts a UUID in capitals', async () => {
      const result = await run('start', {
        hostId: 'a',
        uuid: machines.db.uuid.toUpperCase(),
      });

      expect(result.machine.state).toBe('running');
    });
  });

  describe('conflict and failure', () => {
    it.each(['start', 'resume'] as const)(
      'refuses %s that does not fit the machine’s state with InvalidState',
      async (action) => {
        await expect(
          run(action, action === 'start' ? machines.web : machines.web),
        ).rejects.toEqual(adapterError('InvalidState'));
        await expect(
          world.model.getMachine(admin, machines.web),
        ).resolves.toMatchObject({ machine: { state: 'running' } });
      },
    );

    it.each(['shutdown', 'force-off', 'reboot', 'reset', 'pause'] as const)(
      'refuses %s on a machine that is shut off',
      async (action) => {
        await expect(run(action, machines.db)).rejects.toEqual(
          adapterError('InvalidState'),
        );
        expect(await world.claimed()).not.toContain(keyOf(machines.db));
      },
    );

    it('answers a machine that does not exist with NotFound', async () => {
      await expect(
        run('start', {
          hostId: 'a',
          uuid: '00000000-0000-4000-8000-00000000dead',
        }),
      ).rejects.toEqual(adapterError('NotFound'));
      await expect(
        run('start', { hostId: 'nope', uuid: machines.db.uuid }),
      ).rejects.toEqual(adapterError('NotFound'));
    });

    it('passes a connection that is lost to the caller and leaves no claim behind', async () => {
      world.fake.drop('a');
      await settle();

      await expect(run('start', machines.db)).rejects.toEqual(
        adapterError('HostUnavailable'),
      );
      expect(await world.claimed()).not.toContain(keyOf(machines.db));
    });

    it('passes a failure of the call through unchanged', async () => {
      world.fake.failNext(
        'shutdown',
        new LibvirtAdapterError('ConnectionLost'),
      );

      await expect(run('shutdown')).rejects.toEqual(
        adapterError('ConnectionLost'),
      );
    });

    it.each([
      ['Timeout', 'host_busy', 'Timeout'],
      ['HostUnavailable', undefined, 'ConnectionLost'],
      ['NotFound', undefined, 'NotFound'],
    ] as const)(
      'does not take a change that ran for one that failed when the read after it says %s %s',
      async (kind, reason, reported) => {
        world.fake.failNext(
          'getMachine',
          new LibvirtAdapterError(kind, undefined, reason),
        );

        const error = await run('shutdown').catch((thrown: unknown) => thrown);

        expect(error).toBeInstanceOf(MachineUnreadError);
        // Neither may ask to send the change again, as host_busy and HostUnavailable do.
        expect(error).toMatchObject({ kind: reported, reason: undefined });
        expect(handles).toMatchObject([{ outcome: { ok: true } }]);
      },
    );

    it('releases the claim of a start that libvirt refused', async () => {
      world.fake.failNext('start', new LibvirtAdapterError('Failed'));

      await expect(run('start', machines.db)).rejects.toEqual(
        adapterError('Failed'),
      );
      expect(await world.claimed()).not.toContain(keyOf(machines.db));
    });

    it('keeps the claim of a start whose outcome is unknown until the machine is observed', async () => {
      world.fake.failNext('start', new LibvirtAdapterError('Timeout'));

      await expect(run('start', machines.db)).rejects.toEqual(
        adapterError('Timeout'),
      );
      expect(await world.claimed()).toContain(keyOf(machines.db));

      // The host reconnects and the machine turns out to be shut off.
      world.fake.restore('a');
      await settle();
      expect(await world.claimed()).not.toContain(keyOf(machines.db));
    });

    it('reads a machine again after an uncertain start and settles its claim', async () => {
      world.fake.failNext('start', new LibvirtAdapterError('Timeout'));
      await expect(run('start', machines.db)).rejects.toEqual(
        adapterError('Timeout'),
      );
      expect(await world.claimed()).toContain(keyOf(machines.db));

      await jest.advanceTimersByTimeAsync(3_000);
      await world.flush();

      expect(await world.claimed()).not.toContain(keyOf(machines.db));
    });

    it('stops reading again once the host is not connected', async () => {
      world.fake.failNext('start', new LibvirtAdapterError('Timeout'));
      await expect(run('start', machines.db)).rejects.toEqual(
        adapterError('Timeout'),
      );
      world.fake.drop('a');
      await jest.advanceTimersByTimeAsync(60_000);
      await world.flush();

      expect(await world.claimed()).toContain(keyOf(machines.db));
    });

    it('cancels the pending read when the service is destroyed', async () => {
      world.fake.failNext('start', new LibvirtAdapterError('ConnectionLost'));
      await expect(run('start', machines.db)).rejects.toEqual(
        adapterError('ConnectionLost'),
      );
      world.lifecycle.onModuleDestroy();
      await jest.advanceTimersByTimeAsync(60_000);
      await world.flush();

      expect(await world.claimed()).toContain(keyOf(machines.db));
    });
  });

  describe('scope', () => {
    it('answers NotFound for a machine the caller does not own, and does nothing to it', async () => {
      await expect(
        run('force-off', machines.web, userContext(bob)),
      ).rejects.toEqual(adapterError('NotFound'));
      await expect(
        world.lifecycle.setAutostart(userContext(bob), machines.web, true),
      ).rejects.toEqual(adapterError('NotFound'));
      expect(world.fake.callCount('forceOff')).toBe(0);
      expect(world.fake.callCount('setAutostart')).toBe(0);
    });

    it('lets an owner act on their own machine and `all` on any', async () => {
      await run('pause', machines.web, userContext(alice));
      await run('pause', machines.ci, userContext(admin));
    });

    it('does not let an owner act on a machine nobody owns', async () => {
      const free = defined(world.fake, 'a', 'free');

      await expect(run('start', free, userContext(alice))).rejects.toEqual(
        adapterError('NotFound'),
      );
      await expect(run('start', free)).resolves.toBeDefined();
    });
  });

  describe('open-machine limit', () => {
    it('refuses a start past the limit with 409 open_machine_quota_exceeded and changes nothing', async () => {
      // alice has a-web running; one is her limit.
      await expect(
        run('start', machines.db, userContext(alice, 1)),
      ).rejects.toEqual(quotaConflict);

      expect(world.fake.callCount('start')).toBe(0);
      expect(await world.claimed()).not.toContain(keyOf(machines.db));
    });

    it('allows a start that fits the limit and claims the slot', async () => {
      await run('start', machines.db, userContext(alice, 2));

      expect(await world.claimed()).toContain(keyOf(machines.db));
      await expect(
        run('start', defined(world.fake, 'a', 'x'), userContext(admin, 2)),
      ).resolves.toBeDefined();
    });

    it('shares the limit with the owner’s open devices', async () => {
      world.devices.set('alice', 1);

      await expect(
        run('start', machines.db, userContext(alice, 2)),
      ).rejects.toEqual(quotaConflict);
      await expect(
        run('start', machines.db, userContext(alice, 3)),
      ).resolves.toBeDefined();
    });

    it('counts the owner’s machines for the owner, not the caller', async () => {
      // An administrator’s own machines do not count against alice’s limit,
      // and alice’s machine is checked against the limit the web service sent.
      await expect(
        run('start', machines.db, userContext(admin, 1)),
      ).rejects.toEqual(quotaConflict);
    });

    it('does not enforce a limit without one, or while resource quotas are off', async () => {
      await expect(run('start', machines.db)).resolves.toBeDefined();
      await run('force-off', machines.db);
      world.enabled.delete('feature.resource-quota');
      await expect(
        run('start', machines.db, userContext(alice, 0)),
      ).resolves.toBeDefined();
    });

    it('never counts or refuses a machine nobody owns', async () => {
      const free = defined(world.fake, 'a', 'free');

      const started = await run('start', free, userContext(admin, 0));

      expect(started.machine.state).toBe('running');
      // alice still has a-web only.
      await expect(
        run('start', machines.db, userContext(alice, 2)),
      ).resolves.toBeDefined();
    });

    it('keeps a paused machine open', async () => {
      await run('pause', machines.web);

      expect(await world.claimed()).toContain(keyOf(machines.web));
      await expect(
        run('start', machines.db, userContext(alice, 1)),
      ).rejects.toEqual(quotaConflict);
    });

    it('does not ask a resume of a paused machine for a slot', async () => {
      await run('pause', machines.web);

      await expect(
        run('resume', machines.web, userContext(alice, 1)),
      ).resolves.toMatchObject({ machine: { state: 'running' } });
    });

    it('asks a resume of a machine that is shut off for a slot, and releases it when libvirt refuses', async () => {
      await expect(
        run('resume', machines.db, userContext(alice, 1)),
      ).rejects.toEqual(quotaConflict);
      await expect(
        run('resume', machines.db, userContext(alice, 5)),
      ).rejects.toEqual(adapterError('InvalidState'));

      expect(await world.claimed()).not.toContain(keyOf(machines.db));
    });

    it('frees the slot when the machine stops, however it stops', async () => {
      await run('force-off', machines.web);
      expect(await world.claimed()).not.toContain(keyOf(machines.web));
      await expect(
        run('start', machines.db, userContext(alice, 1)),
      ).resolves.toBeDefined();

      // A shutdown that completes later, seen through the inventory.
      world.fake.forceOffMachine('a', machines.db.uuid);
      await settle();
      expect(await world.claimed()).not.toContain(keyOf(machines.db));
    });

    it('gives a start that is refused after the claim the old state back', async () => {
      // a-web runs and is claimed; a start of it is refused by libvirt and must not free its slot.
      await expect(run('start', machines.web)).rejects.toEqual(
        adapterError('InvalidState'),
      );

      expect(await world.claimed()).toContain(keyOf(machines.web));
    });
  });

  describe('machines started and stopped outside Rebroid', () => {
    it('claims a start from virsh even when that puts the owner over the limit, and then refuses more', async () => {
      world.fake.startMachine('a', machines.db.uuid);
      await settle();

      expect(await world.claimed()).toEqual(
        expect.arrayContaining([keyOf(machines.web), keyOf(machines.db)]),
      );
      const extra = defined(world.fake, 'a', 'extra');
      await world.own(extra, 'alice');
      await expect(run('start', extra, userContext(alice, 1))).rejects.toEqual(
        quotaConflict,
      );
    });

    it('claims machines running when the app starts and when an owner is assigned later', async () => {
      const free = defined(world.fake, 'a', 'free');
      world.fake.startMachine('a', free.uuid);
      await settle();
      await world.own(free, 'alice');

      await expect(
        run('start', machines.db, userContext(alice, 2)),
      ).rejects.toEqual(quotaConflict);
    });

    it('releases a machine that is undefined while running', async () => {
      world.fake.undefineMachine('a', machines.web.uuid);
      await settle();

      expect(await world.claimed()).not.toContain(keyOf(machines.web));
    });

    it('reconciles every claim of a host on `resynced`', async () => {
      world.fake.drop('a');
      await settle();
      // Changes the events of a lost connection never delivered.
      world.fake.changeMachineQuietly('a', machines.db.uuid, (detail) => {
        detail.state = 'running';
      });
      world.fake.changeMachineQuietly('a', machines.web.uuid, (detail) => {
        detail.state = 'shutoff';
      });
      expect(await world.claimed()).toContain(keyOf(machines.web));

      world.fake.restore('a');
      await settle();

      const claimed = await world.claimed();
      expect(claimed).toContain(keyOf(machines.db));
      expect(claimed).not.toContain(keyOf(machines.web));
      // The other host kept its claim.
      expect(claimed).toContain(keyOf(machines.ci));
    });

    it('drops the claims of a host that is removed', async () => {
      world.fake.deleteHost('b');
      await settle();

      // What is left is host a: the running a-web and the paused a-scratch.
      expect(await world.claimed()).toEqual([
        keyOf(machines.web),
        'a/a0000000-0000-4000-8000-000000000003',
      ]);
    });

    it('keeps the claims of a host that is disabled, though its inventory is dropped', async () => {
      world.fake.disable('b');
      await settle();

      expect(await world.claimed()).toContain(keyOf(machines.ci));
    });

    it('keeps the claims of a host that is only unreachable', async () => {
      world.fake.drop('b');
      await settle();

      expect(await world.claimed()).toContain(keyOf(machines.ci));
    });

    it('counts nothing while the feature is off, so devices are not held back by machines', async () => {
      world.enabled.delete('feature.virtual-machines');
      world.enabled.add('feature.resource-quota');
      world.devices.set('alice', 0);

      await expect(
        world.ledger.assertOpenMachineSlot(
          world.database.db.manager,
          'alice',
          1,
          () => new Error('over'),
        ),
      ).resolves.toBeUndefined();
    });
  });

  describe('ordering and parallelism', () => {
    it('runs actions on one machine one at a time, in the order they came', async () => {
      const release = world.fake.hold('reboot');
      const reboot = run('reboot');
      await world.flush();
      const pause = run('pause');
      await world.flush();

      expect(world.fake.callCount('pause')).toBe(0);

      release();
      await Promise.all([reboot, pause]);
      expect(
        world.fake.calls
          .map(({ call }) => call)
          .filter((call) => ['reboot', 'pause'].includes(call)),
      ).toEqual(['reboot', 'pause']);
      expect(recorded).toEqual([
        `reboot:${machines.web.uuid}`,
        `pause:${machines.web.uuid}`,
      ]);
    });

    it('forces a machine off while another change of it hangs', async () => {
      const release = world.fake.hold('reboot');
      const hanging = run('reboot').catch(
        (error: LibvirtAdapterError) => error,
      );
      await world.flush();

      const { machine } = await run('force-off');

      expect(machine.state).toBe('shutoff');
      expect(await world.claimed()).not.toContain(keyOf(machines.web));
      release();
      await expect(hanging).resolves.toEqual(adapterError('InvalidState'));
    });

    it('keeps the claim of a start that a force-off overlaps', async () => {
      const release = world.fake.hold('start');
      const starting = run('start', machines.db);
      await world.flush();

      await expect(run('force-off', machines.db)).rejects.toEqual(
        adapterError('InvalidState'),
      );
      await settle();
      expect(await world.claimed()).toContain(keyOf(machines.db));

      release();
      await starting;
      expect(await world.claimed()).toContain(keyOf(machines.db));
    });

    it('drops the claim of a start whose slow last read is overtaken by a force-off', async () => {
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const inventory = world.fake.inventoryPort;
      const read = inventory.getMachine.bind(inventory);
      jest
        .spyOn(inventory, 'getMachine')
        .mockImplementationOnce(async (ref, signal) => {
          const running = await read(ref, signal);
          await gate;
          return running;
        });
      const starting = run('start', machines.db);
      await world.flush();
      await run('force-off', machines.db);
      await settle();

      release();
      await expect(starting).resolves.toMatchObject({
        machine: { state: 'shutoff' },
      });
      expect(await world.claimed()).not.toContain(keyOf(machines.db));
    });

    it('lets other machines and other hosts go on while one machine’s action waits', async () => {
      const second = defined(world.fake, 'a', 'second');
      await world.own(second, 'alice');
      await run('start', second);
      const release = world.fake.hold('reboot', 'a');
      const stuck = run('reboot', machines.web);
      await world.flush();

      const sameHost = await run('pause', second);
      const otherHost = await run('reboot', machines.ci);

      expect(sameHost.machine.state).toBe('paused');
      expect(otherHost.machine.state).toBe('running');
      release();
      await stuck;
    });

    it('lets a queued action see the result of the one before it', async () => {
      const release = world.fake.hold('start');
      const first = run('start', machines.db);
      await world.flush();
      const second = run('start', machines.db).then(
        () => 'accepted',
        (error: LibvirtAdapterError) => error.kind,
      );
      release();
      await first;

      expect(await second).toBe('InvalidState');
    });
  });

  describe('restore guard', () => {
    it('refuses new actions while a restore is in progress', async () => {
      await world.admission.close();

      await expect(run('reboot')).rejects.toEqual(restoreConflict);
      await expect(run('force-off')).rejects.toEqual(restoreConflict);
      expect(world.fake.callCount('forceOff')).toBe(0);
      await expect(
        world.lifecycle.setAutostart(userContext(admin), machines.db, true),
      ).rejects.toEqual(restoreConflict);
      expect(world.fake.callCount('reboot')).toBe(0);

      world.admission.reopen();
      await expect(run('reboot')).resolves.toBeDefined();
    });

    it('lets an action that is already running finish before the restore proceeds', async () => {
      const release = world.fake.hold('reboot');
      const reboot = run('reboot');
      await world.flush();
      let closed = false;
      const closing = world.admission.close().then(() => {
        closed = true;
      });
      await world.flush();

      expect(closed).toBe(false);
      release();
      await reboot;
      await closing;
      expect(closed).toBe(true);
    });

    it('also waits for actions queued behind a running one', async () => {
      const release = world.fake.hold('reboot');
      const reboot = run('reboot');
      const queued = run('pause');
      await world.flush();
      let closed = false;
      const closing = world.admission.close().then(() => {
        closed = true;
      });
      release();
      await Promise.all([reboot, queued, closing]);

      expect(closed).toBe(true);
      expect(world.fake.callCount('pause')).toBe(1);
    });
  });

  describe('actor and in-flight journal', () => {
    it('reports every action with its machine, actor and outcome', async () => {
      await run('start', machines.db, userContext(alice));
      await expect(run('start', machines.db)).rejects.toBeDefined();

      expect(handles).toEqual([
        {
          record: {
            ref: machines.db,
            action: 'start',
            actor: { kind: 'user', userId: 'alice' },
          },
          outcome: { ok: true },
        },
        {
          record: {
            ref: machines.db,
            action: 'start',
            actor: { kind: 'user', userId: 'admin' },
          },
          outcome: { ok: false, error: adapterError('InvalidState') },
        },
      ]);
    });

    it('takes a scheduled task as the actor while the scope is `all`', async () => {
      await world.lifecycle.perform(
        {
          caller: { userId: 'scheduler', scope: 'all' },
          actor: { kind: 'scheduled-task', taskName: 'Nightly stop' },
        },
        machines.web,
        'shutdown',
      );

      expect(handles[0].record.actor).toEqual({
        kind: 'scheduled-task',
        taskName: 'Nightly stop',
      });
    });

    it('does not report an action refused for scope, which never started', async () => {
      await expect(
        run('start', machines.web, userContext(bob)),
      ).rejects.toBeDefined();

      expect(handles).toEqual([]);
    });

    it('reports autostart with the value being set', async () => {
      await world.lifecycle.setAutostart(userContext(admin), machines.db, true);

      expect(handles[0].record).toMatchObject({
        action: 'autostart',
        enabled: true,
      });
    });
  });
});
