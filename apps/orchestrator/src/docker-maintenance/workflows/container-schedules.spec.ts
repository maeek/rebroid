import { AutomationRunStatus } from '../../automations/entities/automation-run.entity';
import { AutomationAuthorizationError } from '../../automations/runner/automation-run-authorization.service';
import { openScheduleWorld } from '../../automations/testing/schedule-world';
import {
  machine,
  step,
} from '../../automations/testing/virtual-machine-run-world';
import { scheduleSkipReason } from '@rebroid/core/automation/schedule-skips';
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
    jest.restoreAllMocks();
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
      status: AutomationRunStatus.Success,
      targetKind: 'container',
      targetAttachmentId: recreated,
    });
    expect(engine.changes()).toEqual([`POST /containers/${recreated}/stop`]);
  });

  it('refuses another container than the one that was picked', async () => {
    engine.put({ name: 'db', id: randomContainerId() });
    const picked = { ...target, id: db };
    const replaced =
      'The container was recreated or renamed after it was chosen.';
    await expect(world.schedule({ target: picked })).rejects.toThrow(replaced);
    const { id } = await world.schedule({ target });
    await expect(
      world.service.update('owner', id, { target: picked }),
    ).rejects.toThrow(replaced);
    // The stored name alone looks nothing up.
    const seen = engine.calls.length;
    await world.service.update('owner', id, { target, name: 'Renamed' });
    expect(engine.calls).toHaveLength(seen);
  });

  it('refuses to save one for a container of Rebroid or without rights', async () => {
    engine.put({ name: 'own', labels: { 'com.rebroid.role': 'x' } });
    await expect(
      world.schedule({ target: { ...target, name: 'own' } }),
    ).rejects.toThrow(
      'This container belongs to Rebroid, so workflows cannot use it.',
    );
    engine.calls.length = 0;
    forgetRights();
    await expect(world.schedule({ target })).rejects.toThrow(
      'The owner of this workflow may not run it on containers. Only administrators can.',
    );
    expect(engine.calls).toEqual([]);
  });

  it('takes no options of a device', async () => {
    await expect(
      world.schedule({ target, profileName: 'work' }),
    ).rejects.toThrow('A container takes no profile or startup options.');
  });

  it.each<[string, () => unknown]>([
    ['containerNotAllowed', () => forgetRights()],
    ['dockerOff', () => world.off.add('feature.docker')],
    ['containerLost', () => engine.containers.splice(0)],
    [
      'containerProtected',
      () => engine.put({ name: 'db', labels: { 'com.rebroid.role': 'x' } }),
    ],
    ['containerEngineAway', () => engine.close()],
  ])('skips a tick with the reason %s', async (reason, change) => {
    const { id } = await world.schedule({ target });
    engine.calls.length = 0;
    change();
    const skipped = await world.tick(id);
    expect(skipped).toMatchObject({ lastRunId: null, lastStatus: 'failed' });
    expect(scheduleSkipReason(skipped.lastError!)).toBe(reason);
    expect(engine.changes()).toEqual([]);
    expect(await world.allRuns()).toEqual([]);
    if (reason === 'containerNotAllowed') expect(engine.calls).toEqual([]);
  });

  it('can still be paused and deleted without rights', async () => {
    const { id } = await world.schedule({ target });
    forgetRights();
    await expect(
      world.service.update('owner', id, { enabled: false }),
    ).resolves.toMatchObject({ enabled: false });
    await world.service.remove('owner', id);
  });

  it('is listed with its workflow by the name of the container', async () => {
    await world.schedule({ target });
    const {
      items: [workflow],
    } = await world.queries.listGrid({ ownerUserId: 'owner' });
    expect(workflow).toMatchObject({
      targetDeviceIds: [],
      targetVirtualMachines: [],
      targetContainers: [{ name: 'db' }],
    });
    const found = async (targetDeviceId: string, targetHostId?: string) =>
      (
        await world.service.listGrid({
          ownerUserId: 'owner',
          targetDeviceId,
          targetHostId,
        })
      ).total;
    expect(await found('db', 'container-engine')).toBe(1);
    expect(await found('db')).toBe(0);
    expect(await found('db', machine.hostId)).toBe(0);
  });
});
