import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { AutomationAuthorizationError } from '../../automations/runner/automation-run-authorization.service';
import { openScheduleWorld } from '../../automations/testing/schedule-world';
import { step } from '../../automations/testing/virtual-machine-run-world';
import { openContainerTarget } from './testing/container-target';

const target = { kind: 'container', name: 'db' } as const;

describe('schedules on containers', () => {
  let world: Awaited<ReturnType<typeof openScheduleWorld>>;
  let engine: Awaited<ReturnType<typeof openContainerTarget>>;

  beforeEach(async () => {
    world = await openScheduleWorld();
    engine = await openContainerTarget(world.targets, world.features);
    engine.put({ name: 'db' });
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

  it('can still be paused and deleted without rights', async () => {
    const { id } = await world.schedule({ target });
    forgetRights();
    await expect(
      world.service.update('owner', id, { enabled: false }),
    ).resolves.toMatchObject({ enabled: false });
    await world.service.remove('owner', id);
  });
});
