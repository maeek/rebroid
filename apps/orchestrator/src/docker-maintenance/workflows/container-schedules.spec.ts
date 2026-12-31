import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { AutomationAuthorizationError } from '../../automations/runner/automation-run-authorization.service';
import { openScheduleWorld } from '../../automations/testing/schedule-world';
import { step } from '../../automations/testing/virtual-machine-run-world';
import { randomContainerId } from '../../docker/testing/fake-container-engine';
import { openContainerTarget } from './testing/container-target';

const target = { kind: 'container', name: 'db' } as const;

describe('schedules on containers', () => {
  let world: Awaited<ReturnType<typeof openScheduleWorld>>;
  let engine: Awaited<ReturnType<typeof openContainerTarget>>;
  let db: string;

  beforeEach(async () => {
    world = await openScheduleWorld();
    engine = await openContainerTarget(world.targets, world.features);
    db = engine.put({ name: 'db' }).Id;
    await world.save('docker', [step('machine.shutdown')]);
  });

  afterEach(async () => {
    await world.close();
    engine.close();
  });

  const forgetRights = () =>
    world.authorization.assertAllowed.mockRejectedValue(
      new AutomationAuthorizationError(
        'No.',
        'request',
        'authorization_rejected',
        403,
      ),
    );

  it('goes on with the container that has the name when it runs', async () => {
    const schedule = await world.schedule({ target: { ...target, id: db } });
    expect(schedule).toMatchObject({
      target,
      targetDeviceId: 'db',
      profileMode: null,
      triggerConfig: { cronExpression: '0 2 * * *' },
    });
    expect(schedule.target).toEqual(target);
    expect(schedule.triggerConfig).not.toHaveProperty('startPolicy');

    const recreated = randomContainerId();
    engine.put({ name: 'db', id: recreated });
    const { lastRunId } = await world.tick(schedule.id);

    expect(await world.finished(lastRunId!)).toMatchObject({
      status: 'success',
      targetKind: 'container',
      targetAttachmentId: recreated,
    });
    expect(engine.changes()).toEqual([`POST /containers/${recreated}/stop`]);
  });

  it('can still be paused and deleted without rights', async () => {
    const { id } = await world.schedule({ target });
    forgetRights();
    await expect(
      world.service.update('owner', id, { enabled: false }),
    ).resolves.toMatchObject({ enabled: false });
    await world.service.remove('owner', id);
  });
});
