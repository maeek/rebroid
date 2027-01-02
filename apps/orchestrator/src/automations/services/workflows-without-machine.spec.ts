import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { assistantSource, requestSources } from '@rebroid/core/access/headers';
import type { CreateAutomationTrigger } from '@rebroid/core/contracts/automation-triggers';
import { noMachineColumns } from '@rebroid/core/automation/stored-target';
import { openScheduleWorld } from '../testing/schedule-world';
import { machine, step } from '../testing/virtual-machine-run-world';

const log = step('debug.log', { with: { message: 'Tick.' } });

describe('schedules of workflows without a machine', () => {
  let world: Awaited<ReturnType<typeof openScheduleWorld>>;

  beforeEach(async () => {
    world = await openScheduleWorld();
    await world.save(null, [log]);
  });

  afterEach(async () => {
    await world.close();
  });

  const plan = (fields: Partial<CreateAutomationTrigger> = {}) =>
    world.schedule({ target: undefined, ...fields });

  it('run on time, and name no machine anywhere', async () => {
    const schedule = await plan();
    expect(schedule).not.toHaveProperty('target');
    expect(schedule).not.toHaveProperty('targetDeviceId');
    await world.restart();

    await world.tick(schedule.id);

    const [run] = await world.allRuns();
    expect(run).toMatchObject({
      ...noMachineColumns('workflow'),
      targetKind: 'none',
      trigger: 'schedule',
    });
    expect(await world.finished(run.id)).toMatchObject({ status: 'success' });
    expect(world.admit).not.toHaveBeenCalled();
  });

  it.each<[string, Partial<CreateAutomationTrigger>, string]>([
    ['a machine', { target: machine }, 'without a machine'],
    ['a profile', { profileName: 'work' }, 'takes no profile or startup'],
  ])('are not created with %s', async (_, fields, message) => {
    await expect(plan(fields)).rejects.toThrow(message);
    expect(await world.triggers.findAll()).toEqual([]);
  });

  it('leave the machine when they get such a workflow, and need one for another', async () => {
    const { id } = await plan();
    await world.save('virtual-machine', [step('machine.start')]);
    await expect(
      world.service.update('owner', id, { target: machine }),
    ).resolves.toMatchObject({ target: machine });
    await world.db
      .getRepository('Automation')
      .save({ ...world.edit([log], null), id: 'alone' });

    const moved = await world.service.update('owner', id, {
      automationId: 'alone',
    });

    expect(moved).not.toHaveProperty('target');
    expect(await world.triggers.findAll()).toMatchObject([
      noMachineColumns('alone'),
    ]);
    await expect(
      world.service.update('owner', id, { automationId: 'workflow' }),
    ).rejects.toThrow('virtual machine');
  });

  it('tell web that an assistant wrote them until a person saves them', async () => {
    const origins = () =>
      world.authorization.assertAllowed.mock.calls.map(
        (call: unknown[]) => call[3],
      );
    const { id, changedByAssistant } = await world.service.create(
      {
        ownerUserId: 'owner',
        name: 'Nightly',
        automationId: 'workflow',
        triggerType: 'schedule',
        triggerConfig: { cronExpression: '0 2 * * *' },
      },
      assistantSource('codex'),
    );
    expect(changedByAssistant).toBe(true);
    await world.tick(id);
    const [run] = await world.allRuns();
    await world.finished(run.id);
    expect(origins()).not.toHaveLength(0);
    for (const origin of origins())
      expect(origin).toMatchObject({ assistant: 'codex' });

    const marked = async (
      ...[change, source]: [
        Parameters<typeof world.service.update>[2],
        Parameters<typeof world.service.update>[3],
      ]
    ) =>
      (await world.service.update('owner', id, change, source))
        .changedByAssistant ?? false;
    // Another token must not hide what an assistant wrote, and a switch shows nobody what it does.
    expect(await marked({ name: 'Weekly' }, requestSources.token)).toBe(true);
    expect(await marked({ enabled: false }, requestSources.console)).toBe(true);
    expect(await marked({ name: 'Nightly' }, requestSources.console)).toBe(
      false,
    );
  });
});
