import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  LibvirtAdapterError,
  type MachineRef,
} from '@rebroid/libvirt-adapter/contracts';
import { InMemoryLibvirt, seedHosts } from '@rebroid/libvirt-adapter/testing';
import type { Caller } from '../scope/caller';
import { openZones } from '../../zones/testing/open-zones';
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

const quotaConflict = expect.objectContaining({
  response: expect.objectContaining({
    statusCode: 409,
    code: 'open_machine_quota_exceeded',
  }),
});
const adapterError = (kind: string) =>
  expect.objectContaining({ name: 'LibvirtAdapterError', kind });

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
    await vi.advanceTimersByTimeAsync(400);
    await world.flush();
  };

  beforeEach(async () => {
    vi.useFakeTimers();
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
  });

  const run = (
    action: Parameters<typeof world.lifecycle.perform>[2],
    ref: MachineRef = machines.web,
    context: MachineActionContext = userContext(admin),
  ) => world.lifecycle.perform(context, ref, action);

  it('starts nothing for an account without the agent, which can still stop what runs there', async () => {
    await world.close();
    world = await openLifecycleWorld(
      new InMemoryLibvirt([
        { id: 'a', seed: seedA },
        { id: 'b', seed: seedB },
      ]),
      journal,
      openZones(['a']),
    );
    const refused = { response: { code: 'agent_not_allowed' } };
    await expect(
      run('start', machines.db, userContext(alice)),
    ).rejects.toMatchObject(refused);
    // The history has it, like a start that the limit refused.
    expect(handles).toMatchObject([{ outcome: { ok: false } }]);
    expect(await world.claimed()).not.toContain(keyOf(machines.db));
    await run('force-off', machines.web, userContext(alice));
    await run('start', machines.db, userContext(admin));
    await run('start', machines.archive, userContext(bob));
  });

  describe('conflict and failure', () => {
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

      await vi.advanceTimersByTimeAsync(3_000);
      await world.flush();

      expect(await world.claimed()).not.toContain(keyOf(machines.db));
    });

    it('stops reading again once the host is not connected', async () => {
      world.fake.failNext('start', new LibvirtAdapterError('Timeout'));
      await expect(run('start', machines.db)).rejects.toEqual(
        adapterError('Timeout'),
      );
      world.fake.drop('a');
      await vi.advanceTimersByTimeAsync(60_000);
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
  });

  describe('machines started and stopped outside Rebroid', () => {
    it('releases a machine that is undefined while running', async () => {
      world.fake.undefineMachine('a', machines.web.uuid);
      await settle();

      expect(await world.claimed()).not.toContain(keyOf(machines.web));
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
  });
});
