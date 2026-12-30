import { BadRequestException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { InMemoryLibvirt, seedHosts } from '@rebroid/libvirt-adapter/testing';
import { ScheduledTaskActionsService } from '../../scheduled-tasks/services/scheduled-task-actions.service';
import { ActivityOutboxSender } from '../activity/activity-outbox.sender';
import type { ActivityReport } from '../activity/activity-rules';
import { MachineActivityRecorder } from '../activity/machine-activity.recorder';
import {
  keyOf,
  lifecycleMachines as machines,
  openLifecycleWorld,
} from '../testing/lifecycle-world';
import type { MachineActionJournal } from './machine-actions';
import {
  shutDownVirtualMachineAction,
  startVirtualMachineAction,
  VirtualMachinePowerScheduledTaskActions,
} from './virtual-machine-power-scheduled-task-actions';
import { jobLogRecorder } from '../../job-log/testing/job-log-recorder';

const [seedA, seedB] = seedHosts(['a', 'b']);

describe('VirtualMachinePowerScheduledTaskActions', () => {
  let world: Awaited<ReturnType<typeof openLifecycleWorld>>;
  let fake: InMemoryLibvirt;
  let registry: ScheduledTaskActionsService;
  let recorder: MachineActivityRecorder;
  let sender: ActivityOutboxSender;
  let limits: { openDeviceLimit: jest.Mock };

  beforeEach(async () => {
    jest.useFakeTimers({
      doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
    });
    // The web app is not answering, so reports stay in the outbox.
    jest.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('refused'));
    fake = new InMemoryLibvirt([
      { id: 'a', seed: seedA },
      { id: 'b', seed: seedB },
    ]);
    const journal: MachineActionJournal = {
      begin: (record) => recorder.begin(record),
    };
    world = await openLifecycleWorld(fake, journal);
    sender = new ActivityOutboxSender(world.database.outbox, {
      get: () => 'x',
    } as unknown as ConfigService);
    recorder = new MachineActivityRecorder(
      world.database.outbox,
      sender,
      world.model,
      fake.inventoryPort,
      fake.eventsPort,
      { isEnabled: (key: string) => world.enabled.has(key) } as never,
    );
    recorder.onModuleInit();
    limits = { openDeviceLimit: jest.fn().mockResolvedValue(undefined) };
    registry = new ScheduledTaskActionsService(
      {
        isEnabled: (key: string) => world.enabled.has(key),
        assertEnabled: (key: string) => {
          if (!world.enabled.has(key)) throw new Error(`${key} is disabled.`);
        },
      } as never,
      jobLogRecorder().log,
    );
    new VirtualMachinePowerScheduledTaskActions(
      registry,
      world.lifecycle,
      world.model,
      limits,
      { isEnabled: (key: string) => world.enabled.has(key) } as never,
    );
    await world.flush();
  });

  afterEach(async () => {
    recorder.onModuleDestroy();
    sender.onModuleDestroy();
    await world.close();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  /** Reports of actions Rebroid ran (changes made outside are left out). */
  const reportedActors = async () => {
    await world.flush();
    const rows = await world.database.outbox.oldest(10);
    return rows
      .map((row) => JSON.parse(row.payload) as ActivityReport)
      .filter(({ actor }) => actor.kind !== 'outside')
      .map(({ action, actor }) => ({ action, actor }));
  };

  describe('saving', () => {
    it('registers both actions behind the feature flag', () => {
      const listed = registry.listActions();
      expect(listed.map(({ type }) => type)).toEqual([
        startVirtualMachineAction,
        shutDownVirtualMachineAction,
      ]);
      world.enabled.delete('feature.virtual-machines');
      expect(registry.listActions()).toEqual([]);
    });

    it('keeps the machine ref and lower-cases the UUID', () => {
      expect(
        registry.normalizePayload(startVirtualMachineAction, {
          hostId: 'a',
          uuid: machines.db.uuid.toUpperCase(),
          extra: 1,
        }),
      ).toEqual({ hostId: 'a', uuid: machines.db.uuid });
    });

    it.each([
      null,
      {},
      { hostId: 'a' },
      { uuid: machines.db.uuid },
      { hostId: 'a', uuid: 'not-a-uuid' },
      { hostId: '', uuid: machines.db.uuid },
      { hostId: 'a b', uuid: machines.db.uuid },
      { hostId: 3, uuid: machines.db.uuid },
    ])('rejects the payload %j by format', (payload) => {
      expect(() =>
        registry.normalizePayload(startVirtualMachineAction, payload),
      ).toThrow(BadRequestException);
    });

    it('rejects a machine that the connected host does not have', () => {
      expect(() =>
        registry.normalizePayload(startVirtualMachineAction, {
          hostId: 'a',
          uuid: 'a0000000-0000-4000-8000-0000000000ff',
        }),
      ).toThrow('not found');
    });

    it('checks by format only when the host has no live snapshot', () => {
      fake.drop('a');
      const unknown = {
        hostId: 'a',
        uuid: 'a0000000-0000-4000-8000-0000000000ff',
      };
      expect(
        registry.normalizePayload(startVirtualMachineAction, unknown),
      ).toEqual(unknown);
      expect(
        registry.normalizePayload(startVirtualMachineAction, {
          hostId: 'gone',
          uuid: machines.db.uuid,
        }),
      ).toEqual({ hostId: 'gone', uuid: machines.db.uuid });
    });
  });

  describe('running', () => {
    it('starts the machine with the owner’s limit and reports the task as the actor', async () => {
      limits.openDeviceLimit.mockResolvedValue(3);

      await registry.run(startVirtualMachineAction, machines.db, 'Morning');

      expect(limits.openDeviceLimit).toHaveBeenCalledWith('alice');
      expect(
        (
          await world.model.getMachine(
            { userId: 'x', scope: 'all' },
            machines.db,
          )
        ).machine.state,
      ).toBe('running');
      expect(await world.claimed()).toContain(`a/${machines.db.uuid}`);
      expect(await reportedActors()).toEqual([
        {
          action: 'start',
          actor: { kind: 'scheduled_task', name: 'Morning' },
        },
      ]);
    });

    it('refuses a start past the owner’s limit', async () => {
      limits.openDeviceLimit.mockResolvedValue(1);
      world.devices.set('alice', 1);

      await expect(
        registry.run(startVirtualMachineAction, machines.db, 'Morning'),
      ).rejects.toMatchObject({
        response: { code: 'open_machine_quota_exceeded' },
      });
    });

    it('does not ask for a limit while the resource quota is off', async () => {
      world.enabled.delete('feature.resource-quota');

      await registry.run(startVirtualMachineAction, machines.db, 'T');

      expect(limits.openDeviceLimit).not.toHaveBeenCalled();
      expect(await world.claimed()).toContain(keyOf(machines.db));
    });

    it('does not ask for a limit for an unowned machine, or on shutdown', async () => {
      const uuid = fake.defineMachine('a', { name: 'a-loose' });
      await world.flush();
      await jest.advanceTimersByTimeAsync(400);

      await registry.run(startVirtualMachineAction, { hostId: 'a', uuid }, 'T');
      expect(limits.openDeviceLimit).toHaveBeenCalledWith(null);
      limits.openDeviceLimit.mockClear();
      await registry.run(shutDownVirtualMachineAction, machines.web, 'T');
      expect(limits.openDeviceLimit).not.toHaveBeenCalled();
      expect(await reportedActors()).toEqual([
        { action: 'start', actor: { kind: 'scheduled_task', name: 'T' } },
        { action: 'shutdown', actor: { kind: 'scheduled_task', name: 'T' } },
      ]);
    });

    it('fails when the limit cannot be checked', async () => {
      limits.openDeviceLimit.mockRejectedValue(new Error('web is down'));

      await expect(
        registry.run(startVirtualMachineAction, machines.db, 'Morning'),
      ).rejects.toThrow('web is down');
    });

    it('fails clearly for a machine that does not exist', async () => {
      await expect(
        registry.run(
          shutDownVirtualMachineAction,
          { hostId: 'a', uuid: 'a0000000-0000-4000-8000-0000000000ff' },
          'Evening',
        ),
      ).rejects.toThrow('Shut down failed: the virtual machine was not found.');
    });

    it('fails clearly when the host is not connected', async () => {
      fake.drop('b');

      await expect(
        registry.run(startVirtualMachineAction, machines.archive, 'Morning'),
      ).rejects.toThrow(/^Start failed: /);
      expect(await world.claimed()).not.toContain(`b/${machines.archive.uuid}`);
    });

    it('validates the stored payload again', async () => {
      await expect(
        registry.run(startVirtualMachineAction, { hostId: 'a' }, 'Morning'),
      ).rejects.toThrow(BadRequestException);
    });

    it('fails as feature disabled while the feature is off, without touching the machine', async () => {
      world.enabled.delete('feature.virtual-machines');

      await expect(
        registry.run(startVirtualMachineAction, machines.db, 'Morning'),
      ).rejects.toThrow('feature.virtual-machines is disabled.');
      expect(limits.openDeviceLimit).not.toHaveBeenCalled();
      expect(await reportedActors()).toEqual([]);
    });
  });
});
