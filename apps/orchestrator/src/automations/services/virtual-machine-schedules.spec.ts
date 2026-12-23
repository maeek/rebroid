import { NotFoundException } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types';
import type { CreateAutomationTriggerDto } from '../dto/automation-trigger.dto';
import {
  AutomationTrigger,
  AutomationTriggerType,
} from '../entities/automation-trigger.entity';
import { Automation } from '../entities/automation.entity';
import {
  AutomationRun,
  AutomationRunStatus,
} from '../entities/automation-run.entity';
import { AutomationTriggersRepository } from '../persistence/automation-triggers.repository';
import { AutomationsRepository } from '../persistence/automations.repository';
import { AutomationCronRegistryService } from '../scheduler/automation-cron-registry.service';
import {
  machine,
  openVirtualMachineRunWorld,
  step,
} from '../testing/virtual-machine-run-world';
import { AutomationTriggerSchedulerService } from './automation-trigger-scheduler.service';
import { AutomationTriggersService } from './automation-triggers.service';
import { AutomationsDtoMapper } from './automations-dto-mapper.service';
import { AutomationsQueryService } from './automations-query.service';

const elsewhere = { ...machine, hostId: 'host-b' };
const log = step('debug.log', { with: { message: 'Tick.' } });

/** Schedules over the real engine and database, with real timers that a test fires by hand. */
const openWorld = async () => {
  const world = await openVirtualMachineRunWorld();
  const triggers = new AutomationTriggersRepository(
    world.db.getRepository(AutomationTrigger),
  );
  const automations = new AutomationsRepository(
    world.db.getRepository(Automation),
  );
  const mapper = new AutomationsDtoMapper({ toYaml: () => '' } as never);
  const queries = new AutomationsQueryService(automations, world.runs, mapper);
  const recorded = jest.spyOn(triggers, 'updateSchedule');
  const open = () => {
    const timers = new SchedulerRegistry();
    const service = new AutomationTriggersService(
      automations,
      triggers,
      world.runner,
      mapper,
      new AutomationTriggerSchedulerService(
        new AutomationCronRegistryService(timers),
      ),
      queries,
      {
        assertOwnerAccess: async (_owner: string, id: string) => {
          if (id !== 'phone') throw new NotFoundException('No such device.');
          return { id, kind: 'managed' };
        },
      } as never,
      world.runs,
      world.targets,
    );
    return { service, timers };
  };
  let current = open();
  /** The workflow as it is saved now. */
  const save = (
    type: WorkflowMachineType = 'virtual-machine',
    steps = [step('machine.start')],
  ) => world.db.getRepository(Automation).save(world.edit(steps, type));
  await save();
  const stop = () => {
    for (const [name] of current.timers.getCronJobs())
      current.timers.deleteCronJob(name);
  };
  return {
    ...world,
    triggers,
    queries,
    save,
    get service() {
      return current.service;
    },
    schedule: (fields: Partial<CreateAutomationTriggerDto> = {}) =>
      current.service.create({
        ownerUserId: 'owner',
        name: 'Nightly start',
        automationId: 'workflow',
        target: machine,
        triggerType: AutomationTriggerType.Schedule,
        triggerConfig: { cronExpression: '0 2 * * *' },
        ...fields,
      }),
    /** Fires a timer and waits until the tick has written what came of it. */
    tick: async (id: string) => {
      const before = recorded.mock.results.length;
      current.timers.getCronJob(`automation-trigger:${id}`).fireOnTick();
      while (recorded.mock.results.length === before)
        await new Promise((resolve) => setImmediate(resolve));
      await recorded.mock.results[before].value;
      return current.service.get('owner', id);
    },
    allRuns: () => world.db.getRepository(AutomationRun).find(),
    restart: async () => {
      stop();
      current = open();
      await current.service.onModuleInit();
    },
    close: async () => {
      stop();
      world.runner.onModuleDestroy();
      await world.db.destroy();
    },
  };
};

describe('schedules on virtual machines', () => {
  let world: Awaited<ReturnType<typeof openWorld>>;

  beforeEach(async () => {
    world = await openWorld();
  });

  afterEach(async () => {
    await world.close();
  });

  it('runs the workflow on the machine of the schedule, with nothing of a device', async () => {
    const schedule = await world.schedule();
    expect(schedule).toMatchObject({
      target: machine,
      targetDeviceId: machine.uuid,
      profileMode: null,
      profileName: null,
      triggerConfig: { cronExpression: '0 2 * * *' },
    });
    expect(schedule.triggerConfig).not.toHaveProperty('startPolicy');

    const { lastRunId } = await world.tick(schedule.id);

    expect(await world.finished(lastRunId!)).toMatchObject({
      status: AutomationRunStatus.Success,
      automationTriggerId: schedule.id,
      trigger: 'schedule',
      targetKind: 'virtual-machine',
      targetHostId: machine.hostId,
      targetDeviceId: machine.uuid,
    });
    expect(world.admit).toHaveBeenLastCalledWith(
      expect.objectContaining({
        target: machine,
        ownerUserId: 'owner',
        unattended: true,
      }),
    );
    expect(world.reauthorize).toHaveBeenCalledWith(
      expect.anything(),
      'machine.start',
    );
  });

  it('keeps its machine after a restart', async () => {
    const { id } = await world.schedule({ target: elsewhere });
    await world.restart();
    const { lastRunId } = await world.tick(id);

    expect(await world.finished(lastRunId!)).toMatchObject({
      targetKind: 'virtual-machine',
      targetHostId: 'host-b',
    });
  });

  it('runs one workflow on the same UUID of two hosts at once', async () => {
    let arrived = 0;
    let release!: () => void;
    const both = new Promise<void>((resolve) => {
      release = resolve;
    });
    world.power.start.mockImplementation(async () => {
      arrived += 1;
      if (arrived === 2) release();
      await both;
      return { alreadyRunning: false };
    });
    const first = await world.schedule();
    const second = await world.schedule({ target: elsewhere });
    const runs = [await world.tick(first.id), await world.tick(second.id)];

    for (const { lastRunId } of runs)
      expect(await world.finished(lastRunId!)).toMatchObject({
        status: AutomationRunStatus.Success,
      });
  });

  it.each<[string, Partial<CreateAutomationTriggerDto>, string]>([
    ['a profile', { profileName: 'work' }, 'takes no profile or startup'],
    [
      'a start policy',
      {
        triggerConfig: {
          cronExpression: '0 2 * * *',
          startPolicy: 'require-running',
        },
      },
      'takes no profile or startup',
    ],
    ['a device as well', { targetDeviceId: 'phone' }, 'not both'],
    [
      'the machine of somebody else',
      { target: { ...machine, uuid: 'b0000000-0000-4000-8000-000000000001' } },
      'was not found',
    ],
    ['no machine', { target: undefined }, 'is required'],
    [
      'a device in its place',
      { target: undefined, targetDeviceId: 'phone' },
      'is for virtual machines and cannot run on a device',
    ],
  ])('is not created with %s', async (_, fields, message) => {
    await expect(world.schedule(fields)).rejects.toThrow(message);
    expect(await world.triggers.findAll()).toEqual([]);
  });

  it('is not created for an Android workflow', async () => {
    await world.save('android', [log]);
    await expect(world.schedule()).rejects.toThrow(
      'is for Android and cannot run on a virtual machine',
    );
  });

  describe('that cannot run', () => {
    const reasons: Record<string, () => unknown> = {
      'The machine is gone.': () =>
        world.admit.mockImplementation(() => {
          throw new NotFoundException('The machine is gone.');
        }),
      'Skipped (feature_disabled): Virtual machines are off.': () =>
        world.off.add('feature.virtual-machines'),
      'This workflow is for Android and cannot run on a virtual machine.': () =>
        world.save('android', [log]),
    };

    it.each(Object.keys(reasons))(
      'skips the tick and stays editable: %s',
      async (reason) => {
        const { id } = await world.schedule();
        await reasons[reason]();
        world.admit.mockClear();

        expect(await world.tick(id)).toMatchObject({
          lastStatus: 'failed',
          lastError: reason,
          lastRunId: null,
          nextRunAt: expect.any(String),
        });
        expect(world.admit.mock.calls.length).toBeLessThanOrEqual(1);
        expect(await world.allRuns()).toEqual([]);

        await expect(
          world.service.update('owner', id, {
            name: 'Renamed',
            // A form sends the machine along with every change.
            target: machine,
            triggerConfig: { cronExpression: '0 3 * * *' },
          }),
        ).resolves.toMatchObject({
          name: 'Renamed',
          target: machine,
          triggerConfig: { cronExpression: '0 3 * * *' },
        });
        await expect(
          world.service.update('owner', id, { enabled: false }),
        ).resolves.toMatchObject({ enabled: false, nextRunAt: null });
        await expect(world.service.remove('owner', id)).resolves.toMatchObject({
          id,
        });
      },
    );

    it('skips a tick while the machine still has a run, and runs at the next one', async () => {
      let finish!: () => void;
      world.power.start.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = () => resolve({ alreadyRunning: false });
          }),
      );
      const { id } = await world.schedule();
      const first = await world.tick(id);
      expect(first).not.toHaveProperty('lastSkippedAt');
      const skippedFrom = new Date().toISOString();
      const skipped = await world.tick(id);
      expect(skipped).toMatchObject({
        lastError:
          'An automation run is already active for this virtual machine.',
      });
      expect(skipped.lastSkippedAt! >= skippedFrom).toBe(true);
      expect(skipped.lastRunAt! <= skippedFrom).toBe(true);
      expect(await world.allRuns()).toHaveLength(1);

      finish();
      await world.finished(first.lastRunId!);
      const next = await world.tick(id);
      expect(next).not.toHaveProperty('lastSkippedAt');
      expect(await world.finished(next.lastRunId!)).toMatchObject({
        status: AutomationRunStatus.Success,
      });
    });
  });

  it('gets another machine only from its owner', async () => {
    const { id } = await world.schedule();
    await expect(
      world.service.update('owner', id, {
        target: { ...machine, uuid: 'b0000000-0000-4000-8000-000000000001' },
      }),
    ).rejects.toThrow('was not found');
    await expect(
      world.service.update('owner', id, { target: elsewhere }),
    ).resolves.toMatchObject({ target: elsewhere });
  });

  it('changes between a device and a machine together with its workflow, and drops what the machine does not have', async () => {
    await world.save('android', [log]);
    const { id } = await world.schedule({
      target: undefined,
      targetDeviceId: 'phone',
      profileMode: 'persistent' as never,
      profileName: 'work',
    });
    await world.save();

    const moved = await world.service.update('owner', id, { target: machine });
    expect(moved).toMatchObject({
      target: machine,
      profileMode: null,
      profileName: null,
    });
    expect(moved.triggerConfig).toEqual({ cronExpression: '0 2 * * *' });

    await world.save('android', [log]);
    await expect(
      world.service.update('owner', id, { targetDeviceId: 'phone' }),
    ).resolves.toMatchObject({
      target: { kind: 'device', id: 'phone' },
      targetDeviceId: 'phone',
      triggerConfig: { startPolicy: 'start-if-needed' },
    });
  });

  it('refuses a change that was made for the same UUID on another host', async () => {
    const { id } = await world.schedule();
    const update = world.triggers.updateConfiguration.bind(world.triggers);
    jest
      .spyOn(world.triggers, 'updateConfiguration')
      .mockImplementationOnce(async (...change) => {
        // Somebody else moves the schedule meanwhile.
        await world.service.update('owner', id, { target: elsewhere });
        return update(...change);
      });

    await expect(
      world.service.update('owner', id, { name: 'Renamed' }),
    ).rejects.toThrow('target changed');
    await expect(world.service.get('owner', id)).resolves.toMatchObject({
      name: 'Nightly start',
      target: elsewhere,
    });
  });

  it('writes the outcome of a tick only to the machine it was for', async () => {
    const { id } = await world.schedule();
    const ticked = (await world.triggers.findByOwnerAndId('owner', id))!;
    await world.service.update('owner', id, { target: elsewhere });
    await world.triggers.updateSchedule(ticked, null, {
      at: new Date(),
      message: 'About the first host.',
    });
    await expect(world.service.get('owner', id)).resolves.toMatchObject({
      lastError: null,
    });
  });

  it('lets a schedule whose device is gone be turned off', async () => {
    await world.save('android', [log]);
    const { id } = await world.schedule({
      target: undefined,
      targetDeviceId: 'phone',
    });
    await world.db
      .getRepository(AutomationTrigger)
      .update(id, { targetDeviceId: 'gone' });

    await expect(
      world.service.update('owner', id, {
        enabled: false,
        targetDeviceId: 'gone',
      }),
    ).resolves.toMatchObject({ enabled: false });
    await expect(
      world.service.update('owner', id, { targetDeviceId: 'other' }),
    ).rejects.toThrow('No such device.');
  });

  it('lists and filters schedules by the host and the UUID', async () => {
    const first = await world.schedule();
    await world.schedule({ target: elsewhere });
    await world.schedule({ target: elsewhere });
    const ownerUserId = 'owner';

    const page = await world.service.listGrid({
      ownerUserId,
      targetDeviceId: machine.uuid,
      targetHostId: machine.hostId,
    });
    expect(page.items.map(({ id }) => id)).toEqual([first.id]);
    // Clients take every one of these for a device.
    expect(page.facets.targetDeviceIds).toEqual([]);
    // A device with the same id is something else.
    await expect(
      world.service.listGrid({ ownerUserId, targetDeviceId: machine.uuid }),
    ).resolves.toMatchObject({ total: 0 });

    const workflows = await world.queries.listGrid({
      ownerUserId,
      targetDeviceId: machine.uuid,
      targetHostId: machine.hostId,
    });
    expect(workflows.items).toHaveLength(1);
    expect(workflows.items[0].targetDeviceIds).toEqual([]);
    expect(workflows.items[0].targetVirtualMachines).toHaveLength(2);
    expect(workflows.items[0].targetVirtualMachines).toEqual(
      expect.arrayContaining(
        [machine, elsewhere].map(({ hostId, uuid }) => ({ hostId, uuid })),
      ),
    );
    await expect(
      world.queries.listGrid({ ownerUserId, targetDeviceId: machine.uuid }),
    ).resolves.toMatchObject({ total: 0 });
  });
});
