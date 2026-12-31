import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { CreateAutomationTrigger } from '@rebroid/core/contracts/automation-triggers';
import { AutomationTrigger } from '../entities/automation-trigger.entity';
import { openScheduleWorld } from '../testing/schedule-world';
import { machine, step } from '../testing/virtual-machine-run-world';

const elsewhere = { ...machine, hostId: 'host-b' };
const log = step('debug.log', { with: { message: 'Tick.' } });

describe('schedules on virtual machines', () => {
  let world: Awaited<ReturnType<typeof openScheduleWorld>>;

  beforeEach(async () => {
    world = await openScheduleWorld();
  });

  afterEach(async () => {
    await world.close();
  });

  it.each<[string, Partial<CreateAutomationTrigger>, string]>([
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
    vi.spyOn(world.triggers, 'updateConfiguration').mockImplementationOnce(
      async (...change) => {
        // Somebody else moves the schedule meanwhile.
        await world.service.update('owner', id, { target: elsewhere });
        return update(...change);
      },
    );

    await expect(
      world.service.update('owner', id, { name: 'Renamed' }),
    ).rejects.toThrow('target changed');
    await expect(world.service.get('owner', id)).resolves.toMatchObject({
      name: 'Nightly start',
      target: elsewhere,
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
});
