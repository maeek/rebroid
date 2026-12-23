import { orchestratorMigrations } from '../../database/migrations';
import type { ExternalAndroidDevicesService } from '../../android-apps/external/devices/external-android-devices.service';
import { androidWorkflowTargets } from '../../android-apps/testing/android-workflow-targets';
import { SerializedSqliteDataSource } from '../../database/serialized-sqlite-data-source';
import { MetricsService } from '../../metrics/metrics.service';
import {
  AutomationRun,
  AutomationRunStatus,
  AutomationRunTrigger,
} from '../entities/automation-run.entity';
import { AutomationRunEventBus } from '../events/automation-run-event-bus.service';
import type { AutomationStepResult } from '../runner/automation-runner.types';
import { SerialQueue } from '../../common/serial-queue';
import { AutomationRunsRepository } from './automation-runs.repository';
import { AutomationRunEvent } from '../entities/automation-run-event.entity';
import {
  AutomationRunEventsRepository,
  AutomationRunTargetConflictError,
} from './automation-run-events.repository';

it('returns each owned run’s latest 80 events and newest summary of each type in sequence order', async () => {
  const database = await new SerializedSqliteDataSource({
    type: 'better-sqlite3',
    database: ':memory:',
    entities: [AutomationRunEvent],
    migrations: orchestratorMigrations,
    migrationsRun: true,
  }).initialize();
  try {
    for (const [id, owner] of [
      ['run', 'owner'],
      ['second', 'owner'],
      ['other', 'different'],
    ]) {
      await database.query(
        `INSERT INTO automation_runs (id, automationId, ownerUserId, targetDeviceId, trigger, status)
         VALUES (?, 'workflow', ?, ?, 'manual', 'success')`,
        [id, owner, id],
      );
    }
    const events = database.getRepository(AutomationRunEvent);
    const base = {
      runId: 'run',
      ownerUserId: 'owner',
      message: 'fixture',
    };
    const rows = [
      { ...base, sequence: 1, type: 'ai.user.message' },
      { ...base, sequence: 2, type: 'ai.user.message' },
      ...Array.from({ length: 1_049 }, (_, index) => ({
        ...base,
        sequence: index + 3,
        type: 'ai.action.decided',
      })),
      { ...base, sequence: 1_052, type: 'ai.message.completed' },
      { ...base, sequence: 1_053, type: 'run.completed' },
      ...Array.from({ length: 81 }, (_, index) => ({
        ...base,
        runId: 'second',
        sequence: index + 1,
        type: 'step.progress',
      })),
      {
        ...base,
        runId: 'other',
        ownerUserId: 'different',
        sequence: 1,
        type: 'ai.user.message',
      },
    ];
    for (let index = 0; index < rows.length; index += 200) {
      await events.insert(rows.slice(index, index + 200));
    }
    const repository = new AutomationRunEventsRepository(
      events,
      database,
      {} as never,
      androidWorkflowTargets(),
      new SerialQueue(),
    );
    const history = await repository.listConversationEvents('owner', [
      'run',
      'second',
      'run',
      'other',
      'missing',
    ]);
    const sequences = (runId: string) =>
      history.filter((event) => event.runId === runId).map((e) => e.sequence);
    expect(sequences('run')).toEqual([
      2,
      ...Array.from({ length: 80 }, (_, i) => 974 + i),
    ]);
    expect(sequences('second')).toEqual(
      Array.from({ length: 80 }, (_, i) => 2 + i),
    );
    const order = history.map((event) => event.sequence);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(history.slice(-2).map((event) => event.type)).toEqual([
      'ai.message.completed',
      'run.completed',
    ]);
    expect(history).toHaveLength(161);
    expect(history.every((event) => event.ownerUserId === 'owner')).toBe(true);
  } finally {
    await database.destroy();
  }
});

const createRunPersistence = async (status = AutomationRunStatus.Running) => {
  const db = await new SerializedSqliteDataSource({
    type: 'better-sqlite3',
    database: ':memory:',
    entities: [AutomationRun, AutomationRunEvent],
    migrations: orchestratorMigrations,
    migrationsRun: true,
  }).initialize();
  const queue = new SerialQueue();
  const runs = new AutomationRunsRepository(
    db.getRepository(AutomationRun),
    queue,
  );
  const attachments = {
    readOwnedAttachmentId: jest
      .fn<
        ReturnType<ExternalAndroidDevicesService['readOwnedAttachmentId']>,
        Parameters<ExternalAndroidDevicesService['readOwnedAttachmentId']>
      >()
      .mockResolvedValue(null),
  };
  const events = new AutomationRunEventsRepository(
    db.getRepository(AutomationRunEvent),
    db,
    new MetricsService(),
    androidWorkflowTargets({}, undefined, attachments),
    queue,
  );
  const run = await db.getRepository(AutomationRun).save({
    ownerUserId: 'owner',
    targetDeviceId: 'app',
    automationId: 'workflow',
    trigger: AutomationRunTrigger.Manual,
    status,
  });
  return { db, runs, events, run, attachments };
};

it('commits exactly one event per legal transition and preserves terminal runs under retries', async () => {
  const { db, events, run } = await createRunPersistence();
  const table = db.getRepository(AutomationRun);
  const { Queued, Running, Canceled, Failed, Success } = AutomationRunStatus;
  const now = new Date();
  const transitions = [
    {
      status: Running,
      startedAt: now,
      targetProfileName: null,
      targetProfileMode: null,
      error: null,
    },
    { status: Success, completedAt: now, error: null },
    { status: Canceled, completedAt: now, error: 'Canceled' },
    { status: Failed, completedAt: now, error: 'Failed' },
  ] as const;
  try {
    for (const source of Object.values(AutomationRunStatus)) {
      for (const transition of transitions) {
        const id = `${source}-${transition.status}`;
        await table.insert({ ...run, id, targetDeviceId: id, status: source });
        const legal =
          source === Queued
            ? transition.status !== Success
            : source === Running && transition.status !== Running;
        const first = await events.transitionRun(id, transition);
        expect(first !== null).toBe(legal);
        expect(await events.transitionRun(id, transition)).toBeNull();
        const log = await events.listReplayPage(run.ownerUserId, id, 0, 10);
        expect(log.map((entry) => entry.sequence)).toEqual(legal ? [1] : []);
        expect(await table.findOneByOrFail({ id })).toMatchObject({
          status: legal ? transition.status : source,
          lastEventSequence: log.length,
        });
      }
    }
  } finally {
    await db.destroy();
  }
});

it('gives a virtual machine one active run, also when another host has its UUID', async () => {
  const { db, events, run } = await createRunPersistence();
  const machine = (targetHostId: string) => ({
    ownerUserId: run.ownerUserId,
    automationId: run.automationId,
    automationTriggerId: null,
    targetKind: 'virtual-machine' as const,
    targetHostId,
    targetDeviceId: 'same-uuid',
    targetProfileName: null,
    targetProfileMode: null,
    trigger: run.trigger,
  });
  try {
    const first = await events.enqueueRun(machine('a'));
    await expect(events.enqueueRun(machine('a'))).rejects.toBeInstanceOf(
      AutomationRunTargetConflictError,
    );
    await expect(events.enqueueRun(machine('b'))).resolves.toMatchObject({
      run: { targetHostId: 'b' },
    });
    // A device has no host, so its id conflicts with no machine.
    await expect(
      events.enqueueRun({
        ...machine(''),
        targetKind: undefined,
        targetHostId: undefined,
      }),
    ).resolves.toMatchObject({ run: { targetDeviceId: 'same-uuid' } });

    await events.transitionRun(first.run.id, {
      status: AutomationRunStatus.Failed,
      completedAt: new Date(),
      error: 'Failed.',
    });
    await expect(events.enqueueRun(machine('a'))).resolves.toBeDefined();
  } finally {
    await db.destroy();
  }
});

it('names the kind and the host of a virtual machine in the events of its run', async () => {
  const { db, events, run } = await createRunPersistence();
  const queued = {
    ownerUserId: run.ownerUserId,
    automationId: run.automationId,
    automationTriggerId: null,
    targetProfileName: null,
    targetProfileMode: null,
    trigger: run.trigger,
  };
  const start = async (target: object) => {
    const { run: created } = await events.enqueueRun({
      ...queued,
      targetDeviceId: 'free',
      ...target,
    });
    await events.transitionRun(created.id, {
      status: AutomationRunStatus.Running,
      startedAt: new Date(),
      targetProfileName: null,
      targetProfileMode: null,
      error: null,
    });
    const log = await events.listReplayPage(run.ownerUserId, created.id, 0, 10);
    return log.map(({ type, data }) => [type, data]);
  };
  const machine = {
    targetKind: 'virtual-machine',
    targetHostId: 'a',
    targetDeviceId: 'uuid',
  };
  try {
    expect(await start(machine)).toEqual([
      ['run.queued', expect.objectContaining(machine)],
      ['run.started', expect.objectContaining(machine)],
    ]);
    // The events of a device's run stay as they were.
    expect(await start({})).toEqual([
      ['run.queued', { automationId: 'workflow', trigger: run.trigger }],
      ['run.started', { automationId: 'workflow' }],
    ]);
  } finally {
    await db.destroy();
  }
});

it('preserves the invocation reservation after the target is released', async () => {
  const { db, events, run } = await createRunPersistence();
  try {
    const input = {
      ownerUserId: run.ownerUserId,
      automationId: run.automationId,
      automationTriggerId: null,
      targetDeviceId: 'free',
      targetProfileName: null,
      targetProfileMode: null,
      trigger: run.trigger,
      shortcutId: 'shortcut',
      shortcutRevision: 2,
      invocationKey: 'invocation',
    };
    const accepted = await events.enqueueRun(input);
    await events.transitionRun(accepted.run.id, {
      status: AutomationRunStatus.Canceled,
      completedAt: new Date(),
      error: null,
    });
    await expect(events.enqueueRun(input)).rejects.toThrow(
      'invocation was already queued',
    );
    await expect(
      events.enqueueRun({ ...input, ownerUserId: 'second' }),
    ).resolves.toMatchObject({ run: { ownerUserId: 'second' } });
  } finally {
    await db.destroy();
  }
});

it('rolls back earlier clear batches and their events when a later run cannot be deleted', async () => {
  const { db, runs, run } = await createRunPersistence(
    AutomationRunStatus.Success,
  );
  try {
    const table = db.getRepository(AutomationRun);
    await table.insert({ ...run, id: 'later' });
    await table.insert({ ...run, id: 'foreign', ownerUserId: 'other' });
    for (const id of [run.id, 'later', 'foreign']) {
      await db.getRepository(AutomationRunEvent).insert({
        runId: id,
        ownerUserId: id === 'foreign' ? 'other' : run.ownerUserId,
        sequence: 1,
        type: 'run.completed',
        message: '',
      });
      await db.query(
        'INSERT INTO automation_run_step_results VALUES (?, 1, ?)',
        [id, '{}'],
      );
    }
    const ids = [
      run.id,
      ...Array<string>(249).fill('missing'),
      'later',
      'foreign',
    ];
    await db.query(`CREATE TRIGGER reject_clear BEFORE DELETE ON automation_runs WHEN OLD.id = 'later'
      BEGIN SELECT RAISE(ABORT, 'fixture rejected deletion'); END`);
    await expect(runs.deleteByIds(run.ownerUserId, ids)).rejects.toThrow(
      'fixture rejected deletion',
    );
    const counts = () =>
      db.query(`SELECT
      (SELECT COUNT(*) FROM automation_runs) AS runs,
      (SELECT COUNT(*) FROM automation_run_events) AS events,
      (SELECT COUNT(*) FROM automation_run_step_results) AS steps`);
    expect(await counts()).toEqual([{ runs: 3, events: 3, steps: 3 }]);
    await db.query('DROP TRIGGER reject_clear');
    await expect(runs.deleteByIds(run.ownerUserId, ids)).resolves.toBe(2);
    expect(await counts()).toEqual([{ runs: 1, events: 1, steps: 1 }]);
    await expect(table.existsBy({ id: 'foreign' })).resolves.toBe(true);
  } finally {
    await db.destroy();
  }
});

it('pins external attachment identity under the queue reservation', async () => {
  const { db, events, attachments } = await createRunPersistence();
  try {
    attachments.readOwnedAttachmentId.mockImplementation(
      async (transaction, deviceId, ownerUserId) => {
        expect(transaction.queryRunner?.isTransactionActive).toBe(true);
        expect(deviceId).toBe('phone');
        expect(ownerUserId).toBe('owner');
        return 'current';
      },
    );
    const target = {
      automationId: 'workflow',
      automationTriggerId: null,
      ownerUserId: 'owner',
      targetDeviceId: 'phone',
      targetKind: 'external' as const,
      targetProfileMode: null,
      targetProfileName: null,
      trigger: AutomationRunTrigger.Schedule,
    };
    await expect(
      events.enqueueRun({ ...target, targetAttachmentId: 'previous' }),
    ).rejects.toThrow('attachment changed');
    await expect(events.enqueueRun(target)).resolves.toMatchObject({
      run: { targetAttachmentId: 'current' },
    });
    await expect(
      db.getRepository(AutomationRun).findOneBy({ targetDeviceId: 'phone' }),
    ).resolves.toMatchObject({
      targetAttachmentId: 'current',
    });
  } finally {
    await db.destroy();
  }
});

it('translates a duplicate target reservation and preserves event constraint failures', async () => {
  const { db, events, run } = await createRunPersistence();
  try {
    const input = {
      automationId: run.automationId,
      automationTriggerId: null,
      ownerUserId: run.ownerUserId,
      targetDeviceId: run.targetDeviceId,
      targetProfileMode: null,
      targetProfileName: null,
      trigger: run.trigger,
    };
    await expect(events.enqueueRun(input)).rejects.toBeInstanceOf(
      AutomationRunTargetConflictError,
    );

    await db.query(`CREATE TRIGGER duplicate_event_sequence AFTER INSERT ON automation_run_events
      WHEN NEW.type = 'run.queued' BEGIN
        INSERT INTO automation_run_events (id, runId, ownerUserId, sequence, type, message, dataJson)
        VALUES ('fixture', NEW.runId, NEW.ownerUserId, NEW.sequence, 'run.queued', '', '{}');
      END`);
    await expect(
      events.enqueueRun({ ...input, targetDeviceId: 'available' }),
    ).rejects.toMatchObject({ code: 'SQLITE_CONSTRAINT_UNIQUE' });
    await expect(
      db.query(
        "SELECT id FROM automation_runs WHERE targetDeviceId = 'available'",
      ),
    ).resolves.toEqual([]);
  } finally {
    await db.destroy();
  }
});

it('rolls back admission when its prompt cannot be written and commits the initial history together', async () => {
  const { db, events, run } = await createRunPersistence();
  try {
    const bus = new AutomationRunEventBus(events, { publish: jest.fn() });
    const input = {
      automationId: run.automationId,
      automationTriggerId: null,
      ownerUserId: run.ownerUserId,
      targetDeviceId: 'another-app',
      targetProfileMode: null,
      targetProfileName: null,
      trigger: AutomationRunTrigger.Manual,
    };
    const prompt = { prompt: 'Open settings', clientMessageId: 'turn-1' };
    await db.query(`CREATE TRIGGER reject_prompt BEFORE INSERT ON automation_run_events
      WHEN NEW.type = 'ai.user.message' BEGIN SELECT RAISE(ABORT, 'fixture rejected prompt'); END`);
    await expect(bus.enqueueRun(input, prompt)).rejects.toThrow(
      'fixture rejected prompt',
    );
    expect(
      await db.query(
        'SELECT id FROM automation_runs WHERE targetDeviceId = ?',
        [input.targetDeviceId],
      ),
    ).toEqual([]);
    expect(await db.query('SELECT type FROM automation_run_events')).toEqual(
      [],
    );
    await db.query('DROP TRIGGER reject_prompt');

    const queued = await bus.enqueueRun(input, prompt);
    expect(queued).toMatchObject({
      status: AutomationRunStatus.Queued,
      lastEventSequence: 2,
    });
    await bus.transitionRun(queued.id, {
      status: AutomationRunStatus.Canceled,
      completedAt: new Date(),
      error: 'Canceled by user.',
    });
    await expect(
      bus.listPage(queued.ownerUserId, queued.id, 0),
    ).resolves.toMatchObject({
      events: [
        { type: 'run.queued', sequence: 1 },
        {
          type: 'ai.user.message',
          sequence: 2,
          message: prompt.prompt,
          data: { clientMessageId: prompt.clientMessageId },
        },
        { type: 'run.canceled', sequence: 3 },
      ],
    });
  } finally {
    await db.destroy();
  }
});

it('publishes step admission only while the owning run is active', async () => {
  const { db, events, run } = await createRunPersistence();
  try {
    const bus = new AutomationRunEventBus(events, { publish: jest.fn() });
    const event = {
      runId: run.id,
      ownerUserId: run.ownerUserId,
      type: 'step.started' as const,
    };
    const received = jest.spyOn(bus, 'publish');
    await expect(
      bus.emitWhileRunning({ ...event, ownerUserId: 'another-user' }),
    ).resolves.toBe(false);
    await expect(bus.emitWhileRunning(event)).resolves.toBe(true);
    await bus.transitionRun(run.id, {
      status: AutomationRunStatus.Canceled,
      completedAt: new Date(),
      error: null,
    });
    await expect(bus.emitWhileRunning(event)).resolves.toBe(false);
    expect(received.mock.calls.map(([item]) => item.type)).toEqual([
      'step.started',
      'run.canceled',
    ]);
  } finally {
    await db.destroy();
  }
});

it('publishes preparation only while the owning run remains queued', async () => {
  const { db, events, run } = await createRunPersistence(
    AutomationRunStatus.Queued,
  );
  try {
    const bus = new AutomationRunEventBus(events, { publish: jest.fn() });
    const received = jest.spyOn(bus, 'publish');
    const progress = {
      runId: run.id,
      ownerUserId: run.ownerUserId,
      type: 'run.preparing' as const,
    };
    await bus.emitWhileQueued({ ...progress, ownerUserId: 'another-owner' });
    await bus.emitWhileQueued(progress);
    await bus.transitionRun(run.id, {
      status: AutomationRunStatus.Canceled,
      completedAt: new Date(),
      error: null,
    });
    await bus.emitWhileQueued(progress);

    expect(
      received.mock.calls.map(([event]) => [event.type, event.sequence]),
    ).toEqual([
      ['run.preparing', 1],
      ['run.canceled', 2],
    ]);
  } finally {
    await db.destroy();
  }
});

it('publishes workflow history after an unrelated SQLite rollback and preserves ordinary writes', async () => {
  const { db, events, run } = await createRunPersistence();
  let resume!: () => void;
  let entered!: () => void;
  const held = new Promise<void>((resolve) => {
    resume = resolve;
  });
  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });
  try {
    await db.query('CREATE TABLE lifecycle_fixture (state TEXT NOT NULL)');
    const transaction = db.transaction(async (manager) => {
      await manager.query("INSERT INTO lifecycle_fixture VALUES ('rollback')");
      entered();
      await held;
      throw new Error('lifecycle failed');
    });
    const rolledBack = expect(transaction).rejects.toThrow('lifecycle failed');
    await started;

    const bus = new AutomationRunEventBus(events, { publish: jest.fn() });
    const received = jest.spyOn(bus, 'publish');
    const event = bus.emitWhileRunning({
      runId: run.id,
      ownerUserId: run.ownerUserId,
      type: 'step.started',
    });
    const ordinary = db.query(
      "INSERT INTO lifecycle_fixture VALUES ('committed')",
    );
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(received).not.toHaveBeenCalled();

    resume();
    await rolledBack;
    await expect(event).resolves.toBe(true);
    await ordinary;
    expect(received).toHaveBeenCalledTimes(1);
    expect(
      await events.listReplayPage(
        run.ownerUserId,
        run.id,
        0,
        Number.MAX_SAFE_INTEGER,
      ),
    ).toMatchObject([{ sequence: 1 }]);
    expect(await db.query('SELECT state FROM lifecycle_fixture')).toEqual([
      { state: 'committed' },
    ]);
  } finally {
    resume();
    await db.destroy();
  }
});

it('commits the start event with the runtime profile and rolls both back on failure', async () => {
  const { db, runs, events, run } = await createRunPersistence(
    AutomationRunStatus.Queued,
  );
  try {
    const bus = new AutomationRunEventBus(events, { publish: jest.fn() });
    const received = jest.spyOn(bus, 'publish');
    const startedAt = new Date();
    const start = () =>
      bus.transitionRun(run.id, {
        status: AutomationRunStatus.Running,
        startedAt,
        targetProfileMode: 'persistent',
        targetProfileName: 'default',
        error: null,
      });
    await db.query(`CREATE TRIGGER reject_event BEFORE INSERT ON automation_run_events
      BEGIN SELECT RAISE(ABORT, 'fixture rejected event'); END`);
    await expect(start()).rejects.toThrow('fixture rejected event');
    await expect(runs.findById(run.id)).resolves.toMatchObject({
      status: AutomationRunStatus.Queued,
      startedAt: null,
      targetProfileName: null,
      lastEventSequence: 0,
    });
    expect(received).not.toHaveBeenCalled();
    await db.query('DROP TRIGGER reject_event');

    const [started, canceled] = await Promise.all([
      start(),
      bus.transitionRun(run.id, {
        status: AutomationRunStatus.Canceled,
        completedAt: new Date(),
        error: 'Canceled by user.',
      }),
    ]);
    expect(started).toMatchObject({
      status: AutomationRunStatus.Running,
      startedAt,
      targetProfileName: 'default',
      lastEventSequence: 1,
    });
    expect(canceled).toMatchObject({
      status: AutomationRunStatus.Canceled,
      lastEventSequence: 2,
    });
    await expect(start()).resolves.toBeNull();
    expect(received.mock.calls.map(([event]) => event)).toMatchObject([
      { type: 'run.started', sequence: 1 },
      { type: 'run.canceled', sequence: 2 },
    ]);
  } finally {
    await db.destroy();
  }
});

it('rolls back a terminal status and sequence when event insertion fails, then publishes only the committed winner', async () => {
  const { db, runs, events, run } = await createRunPersistence();
  try {
    const bus = new AutomationRunEventBus(events, { publish: jest.fn() });
    const received = jest.spyOn(bus, 'publish');
    const finish = (
      status: AutomationRunStatus.Success | AutomationRunStatus.Canceled,
    ) =>
      bus.transitionRun(run.id, {
        status,
        completedAt: new Date(),
        error: null,
      });
    await db.query(`CREATE TRIGGER reject_event BEFORE INSERT ON automation_run_events
      BEGIN SELECT RAISE(ABORT, 'fixture rejected event'); END`);
    await expect(finish(AutomationRunStatus.Success)).rejects.toThrow(
      'fixture rejected event',
    );
    await expect(runs.findById(run.id)).resolves.toMatchObject({
      status: AutomationRunStatus.Running,
      lastEventSequence: 0,
    });
    expect(received).not.toHaveBeenCalled();
    await db.query('DROP TRIGGER reject_event');

    const [winner, loser] = await Promise.all([
      finish(AutomationRunStatus.Canceled),
      finish(AutomationRunStatus.Success),
    ]);
    expect(winner).toMatchObject({
      status: AutomationRunStatus.Canceled,
      lastEventSequence: 1,
    });
    expect(loser).toBeNull();
    const replay = await events.listReplayPage(
      'owner',
      run.id,
      0,
      Number.MAX_SAFE_INTEGER,
    );
    expect(replay).toMatchObject([{ type: 'run.canceled', sequence: 1 }]);
    expect(received).toHaveBeenCalledTimes(1);
    expect(received).toHaveBeenCalledWith(replay[0]);
  } finally {
    await db.destroy();
  }
});

it('reads the failure code and request ID from the owner’s terminal event', async () => {
  const { db, events, run } = await createRunPersistence();
  try {
    await events.transitionRun(
      run.id,
      {
        status: AutomationRunStatus.Failed,
        error: 'Unavailable',
        completedAt: new Date(),
      },
      {
        code: 'authorization_unreachable',
        requestId: 'authorization-request-1',
      },
    );
    await expect(
      events.findFailureDetails(run.ownerUserId, run.id),
    ).resolves.toEqual({
      failureCode: 'authorization_unreachable',
      failureRequestId: 'authorization-request-1',
    });
    await expect(events.findFailureDetails('other', run.id)).resolves.toEqual(
      {},
    );
  } finally {
    await db.destroy();
  }
});

it('bounds a page of run history by payload bytes', async () => {
  const { db, events, run } = await createRunPersistence();
  try {
    const append = (text: string) =>
      events.appendWhileRunning({
        runId: run.id,
        ownerUserId: run.ownerUserId,
        type: 'step.progress',
        data: { text },
      });
    await append('é'.repeat(300_000));
    await append('é'.repeat(300_000));
    await append('x'.repeat(1_100_000));
    await append('arrived after replay began');

    const replay = (after: number) =>
      events.listReplayPage(run.ownerUserId, run.id, after, 3);
    await expect(replay(0)).resolves.toMatchObject([{ sequence: 1 }]);
    await expect(replay(1)).resolves.toMatchObject([{ sequence: 2 }]);
    await expect(replay(2)).resolves.toMatchObject([{ sequence: 3 }]);
    await expect(replay(3)).resolves.toEqual([]);
    await expect(
      events.listReplayPage('other-owner', run.id, 0, 3),
    ).resolves.toEqual([]);

    const bus = new AutomationRunEventBus(events, { publish: jest.fn() });
    const history = (after: number) =>
      bus.listPage(run.ownerUserId, run.id, after);
    await expect(history(0)).resolves.toMatchObject({
      events: [{ sequence: 1 }],
      nextAfter: 1,
    });
    await expect(history(1)).resolves.toMatchObject({
      events: [{ sequence: 2 }],
      nextAfter: 2,
    });
    await expect(history(2)).resolves.toMatchObject({
      events: [{ sequence: 3 }],
      nextAfter: 3,
    });
    await expect(history(3)).resolves.toMatchObject({
      events: [{ sequence: 4 }],
      nextAfter: null,
    });
    await expect(history(4)).resolves.toEqual({ events: [], nextAfter: null });
    await expect(bus.listPage('other-owner', run.id, 0)).resolves.toEqual({
      events: [],
      nextAfter: null,
    });
  } finally {
    await db.destroy();
  }
});

it('projects ordered step results through the run and fences writes after cancellation', async () => {
  const { db, runs, events, run } = await createRunPersistence();
  try {
    const bus = new AutomationRunEventBus(events, { publish: jest.fn() });
    const received = jest.spyOn(bus, 'publish');
    const result = (stepId: string): AutomationStepResult => ({
      stepId,
      uses: 'flow.wait',
      status: 'success',
      startedAt: '2026-11-11T00:00:00.000Z',
      completedAt: '2026-11-11T00:00:01.000Z',
      output: { stepId },
      error: null,
    });
    const record = (outcome: AutomationStepResult) =>
      bus.recordStepOutcome(
        {
          runId: run.id,
          ownerUserId: run.ownerUserId,
          stepId: outcome.stepId,
          type: 'step.completed',
        },
        outcome,
      );
    const first = result('first');
    const second = result('second');
    await expect(
      runs.findByOwnerAndId(run.ownerUserId, run.id),
    ).resolves.toMatchObject({
      stepResultsJson: '[]',
    });
    await db.query(`CREATE TRIGGER reject_event BEFORE INSERT ON automation_run_events
      BEGIN SELECT RAISE(ABORT, 'fixture rejected event'); END`);
    await expect(record(first)).rejects.toThrow('fixture rejected event');
    expect(await db.query('SELECT * FROM automation_run_step_results')).toEqual(
      [],
    );
    expect(received).not.toHaveBeenCalled();
    await db.query('DROP TRIGGER reject_event');
    await expect(record(first)).resolves.toBe(true);
    await expect(record(second)).resolves.toBe(true);
    const canceled = await events.transitionRun(run.id, {
      status: AutomationRunStatus.Canceled,
      completedAt: new Date(),
      error: 'Canceled by user.',
    });
    await expect(record(result('late'))).resolves.toBe(false);
    expect(received.mock.calls.map(([event]) => event)).toMatchObject([
      { sequence: 1, type: 'step.completed', stepId: 'first' },
      { sequence: 2, type: 'step.completed', stepId: 'second' },
    ]);
    const history = await runs.findByOwnerAndId(run.ownerUserId, run.id);
    expect(JSON.parse(history?.stepResultsJson ?? 'null')).toEqual([
      first,
      second,
    ]);
    expect(canceled?.run.status).toBe(AutomationRunStatus.Canceled);
    expect(canceled?.run.stepResultsJson).toBeUndefined();
    expect((await runs.findById(run.id))?.stepResultsJson).toBeUndefined();
    await expect(runs.existsForOwner(run.ownerUserId, run.id)).resolves.toBe(
      true,
    );
    await expect(runs.existsForOwner('other-owner', run.id)).resolves.toBe(
      false,
    );
    await runs.deleteByIds(run.ownerUserId, [run.id]);
    expect(await db.query('SELECT * FROM automation_run_step_results')).toEqual(
      [],
    );
  } finally {
    await db.destroy();
  }
});

it('atomically deduplicates API admissions, detects changed content, and expires receipts independently of run history', async () => {
  const { db, runs, events } = await createRunPersistence();
  const grant = {
    apiTokenId: 'test-token',
    deliveryKey: 'release',
    requestDigest: 'fingerprint',
  };
  const input = {
    ownerUserId: 'owner',
    targetDeviceId: 'target',
    targetProfileMode: null,
    targetProfileName: null,
    automationId: 'workflow',
    automationTriggerId: null,
    trigger: AutomationRunTrigger.Api,
  };
  try {
    const [first, duplicate] = await Promise.allSettled([
      events.enqueueRun(input, undefined, grant),
      events.enqueueRun(input, undefined, grant),
    ]);
    expect(first.status).toBe('fulfilled');
    if (first.status !== 'fulfilled') throw first.reason;
    const runId = first.value.run.id;
    expect(first.value.run.apiTokenId).toBe(grant.apiTokenId);
    expect(duplicate).toMatchObject({ status: 'rejected', reason: { runId } });
    expect(
      await db.query(
        'SELECT count(*) AS count FROM automation_run_events WHERE runId=?',
        [runId],
      ),
    ).toEqual([{ count: 1 }]);
    await expect(
      events.enqueueRun(input, undefined, {
        ...grant,
        requestDigest: 'different',
      }),
    ).rejects.toThrow('different request');
    const busy = { ...grant, deliveryKey: 'new-request' };
    await expect(
      events.enqueueRun(input, undefined, busy),
    ).rejects.toBeInstanceOf(AutomationRunTargetConflictError);
    await expect(runs.readApiReceipt('owner', busy)).resolves.toBeUndefined();
    await runs.deleteByIds('owner', [runId]);
    await expect(runs.readApiReceipt('owner', grant)).resolves.toBe(runId);
    await expect(
      runs.readApiReceipt('another-owner', grant),
    ).resolves.toBeUndefined();
    await expect(
      runs.readApiReceipt('owner', { ...grant, apiTokenId: 'another-token' }),
    ).resolves.toBeUndefined();
    await db.query('UPDATE api_run_receipts SET expiresAt=0');
    await expect(runs.readApiReceipt('owner', grant)).resolves.toBeUndefined();
    await db.query(
      "CREATE TRIGGER reject_receipt BEFORE INSERT ON api_run_receipts BEGIN SELECT RAISE(ABORT,'receipt unavailable'); END",
    );
    await expect(events.enqueueRun(input, undefined, grant)).rejects.toThrow(
      'receipt unavailable',
    );
    expect(
      await db.query('SELECT * FROM automation_runs WHERE targetDeviceId=?', [
        'target',
      ]),
    ).toEqual([]);
    expect(await db.query('SELECT * FROM automation_run_events')).toEqual([]);
    await db.query('DROP TRIGGER reject_receipt');
    const renewed = await events.enqueueRun(input, undefined, grant);
    expect(renewed.run.id).not.toBe(runId);
  } finally {
    await db.destroy();
  }
});
