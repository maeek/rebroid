import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { LibvirtAdapterError } from '@rebroid/libvirt-adapter/contracts';
import { InMemoryLibvirt, seedHosts } from '@rebroid/libvirt-adapter/testing';
import type { ActivityOutboxSender } from '../activity/activity-outbox.sender';
import type { ActivityReport } from '../activity/activity-rules';
import { MachineActivityRecorder } from '../activity/machine-activity.recorder';
import { userContext } from '../lifecycle/machine-actions';
import {
  lifecycleMachines as machines,
  openLifecycleWorld,
} from '../testing/lifecycle-world';
import { ConsoleAutomationState } from './automation/console-automation-state';
import { VmConsoleService } from './vm-console.service';

const [seedA, seedB] = seedHosts(['a', 'b']);
const admin = userContext({ userId: 'admin', scope: 'all' });

describe('console setup activity', () => {
  let world: Awaited<ReturnType<typeof openLifecycleWorld>>;
  let recorder: MachineActivityRecorder;
  let service: VmConsoleService;
  let fake: InMemoryLibvirt;

  beforeEach(async () => {
    fake = new InMemoryLibvirt([
      { id: 'a', seed: seedA },
      { id: 'b', seed: seedB },
    ]);
    world = await openLifecycleWorld(fake, {
      begin: (record) => recorder.begin(record),
    });
    recorder = new MachineActivityRecorder(
      world.database.outbox,
      // Nothing is delivered: the rows are read from the outbox.
      { wake: () => undefined } as unknown as ActivityOutboxSender,
      world.model,
      fake.inventoryPort,
      fake.eventsPort,
      { isEnabled: (key: string) => world.enabled.has(key) } as never,
    );
    recorder.onModuleInit();
    service = new VmConsoleService(
      fake.consolePort,
      world.lifecycle,
      world.model,
      world.metadata,
      new ConsoleAutomationState(),
    );
    await world.flush();
  });

  afterEach(async () => {
    recorder.onModuleDestroy();
    await world.close();
  });

  /** What reached the outbox, oldest first. */
  const recorded = async (): Promise<ActivityReport[]> => {
    await world.flush();
    const rows = await world.database.outbox.oldest(20);
    return rows.map((row) => JSON.parse(row.payload) as ActivityReport);
  };

  it('records "Console set up" with when it applies, by the calling user', async () => {
    await service.setUp(admin, machines.db);

    expect(await recorded()).toEqual([
      expect.objectContaining({
        action: 'console-setup',
        actor: { kind: 'user', userId: 'admin' },
        outcome: 'success',
        appliesAt: 'next-start',
        machine: expect.objectContaining({
          uuid: machines.db.uuid,
          name: 'a-db',
        }),
      }),
    ]);
  });

  it('records a setup that found nothing to change as `already`', async () => {
    await service.setUp(admin, machines.db);
    await service.setUp(admin, machines.db);

    const reports = await recorded();
    expect(reports.map(({ appliesAt }) => appliesAt)).toEqual([
      'next-start',
      'already',
    ]);
  });

  it('records a failed setup with the error kind', async () => {
    fake.failNext('setUpConsole', new LibvirtAdapterError('Failed'));

    await expect(service.setUp(admin, machines.db)).rejects.toMatchObject({
      kind: 'Failed',
    });

    expect(await recorded()).toEqual([
      expect.objectContaining({
        action: 'console-setup',
        outcome: 'failure',
        failure: 'Failed',
      }),
    ]);
  });

  it('records nothing for a machine outside the caller’s scope, or during a restore', async () => {
    await expect(
      service.setUp(
        userContext({ userId: 'bob', scope: 'owner' }),
        machines.db,
      ),
    ).rejects.toMatchObject({ kind: 'NotFound' });
    await world.admission.close();
    await expect(service.setUp(admin, machines.db)).rejects.toMatchObject({
      status: 409,
    });

    expect(await recorded()).toEqual([]);
  });

  it('does not report the machine’s own definition update as a change outside Rebroid', async () => {
    await service.setUp(admin, machines.web);

    expect((await recorded()).map(({ action }) => action)).toEqual([
      'console-setup',
    ]);
  });
});
