import { InitializeSqliteSchema1800000009000 } from '../../database/migrations/1800000009000-initialize-sqlite-schema';
import { SerializedSqliteDataSource } from '../../database/serialized-sqlite-data-source';
import { Automation } from '../entities/automation.entity';
import { AutomationTrigger } from '../entities/automation-trigger.entity';
import { AutomationsRepository } from './automations.repository';

let db: SerializedSqliteDataSource;
let automations: AutomationsRepository;

const counts = async () =>
  (
    await db.query(`SELECT
      (SELECT COUNT(*) FROM automations) AS workflows,
      (SELECT COUNT(*) FROM automation_triggers) AS triggers,
      (SELECT COUNT(*) FROM workflow_webhook_listeners) AS listeners`)
  )[0] as { workflows: number; triggers: number; listeners: number };

beforeEach(async () => {
  db = await new SerializedSqliteDataSource({
    type: 'better-sqlite3',
    database: ':memory:',
    entities: [Automation, AutomationTrigger],
    migrations: [InitializeSqliteSchema1800000009000],
    migrationsRun: true,
  }).initialize();
  automations = new AutomationsRepository(db.getRepository(Automation));
  for (const id of ['workflow', 'kept']) {
    await db.query(
      `INSERT INTO automations (id, ownerUserId, name, definitionJson)
       VALUES (?, 'owner', ?, '{}')`,
      [id, id],
    );
  }
  for (const [id, workflowId] of [
    ['first', 'workflow'],
    ['second', 'workflow'],
    ['other', 'kept'],
  ]) {
    await db.query(
      `INSERT INTO automation_triggers
       (id, ownerUserId, name, automationId, targetDeviceId, triggerType, triggerConfigJson)
       VALUES (?, 'owner', ?, ?, 'app', 'schedule', '{}')`,
      [id, id, workflowId],
    );
  }
  await db.query(
    `INSERT INTO workflow_webhooks (id, ownerUserId, name, digest) VALUES ('hook', 'owner', 'Hook', 'digest')`,
  );
  for (const [id, workflowId] of [
    ['listener', 'workflow'],
    ['kept-listener', 'kept'],
  ]) {
    await db.query(
      `INSERT INTO workflow_webhook_listeners
       (id, endpointId, workflowId, targetDeviceId, definitionHash, configJson, inputSecretsJson)
       VALUES (?, 'hook', ?, 'app', 'hash', '{}', '{}')`,
      [id, workflowId],
    );
  }
});

afterEach(async () => {
  await db.destroy();
});

it('removes a workflow with its triggers and webhook listeners in one transaction', async () => {
  await expect(
    automations.removeWithTriggers('other-owner', 'workflow'),
  ).resolves.toEqual([]);
  expect(await counts()).toEqual({ workflows: 2, triggers: 3, listeners: 2 });

  const removed = await automations.removeWithTriggers('owner', 'workflow');
  expect(removed.sort()).toEqual(['first', 'second']);
  expect(await counts()).toEqual({ workflows: 1, triggers: 1, listeners: 1 });
});

it('keeps the triggers when the workflow cannot be deleted', async () => {
  await db.query(`CREATE TRIGGER reject_removal BEFORE DELETE ON automations
    BEGIN SELECT RAISE(ABORT, 'fixture rejected deletion'); END`);
  await expect(
    automations.removeWithTriggers('owner', 'workflow'),
  ).rejects.toThrow('fixture rejected deletion');
  expect(await counts()).toEqual({ workflows: 2, triggers: 3, listeners: 2 });
});

it('rejects triggers and run events without their parent and cascades their deletion', async () => {
  await expect(
    db.query(
      `INSERT INTO automation_triggers
       (id, ownerUserId, name, automationId, targetDeviceId, triggerType, triggerConfigJson)
       VALUES ('orphan', 'owner', 'Orphan', 'missing', 'app', 'schedule', '{}')`,
    ),
  ).rejects.toThrow('FOREIGN KEY constraint failed');
  await expect(
    db.query(
      `INSERT INTO automation_run_events (id, runId, ownerUserId, sequence, type, message)
       VALUES ('orphan', 'missing', 'owner', 1, 'run.started', '')`,
    ),
  ).rejects.toThrow('FOREIGN KEY constraint failed');

  await db.query(
    `INSERT INTO automation_runs (id, automationId, ownerUserId, targetDeviceId, trigger, status)
     VALUES ('run', 'workflow', 'owner', 'app', 'manual', 'success')`,
  );
  await db.query(
    `INSERT INTO automation_run_events (id, runId, ownerUserId, sequence, type, message)
     VALUES ('event', 'run', 'owner', 1, 'run.completed', '')`,
  );
  await db.query(`DELETE FROM automation_runs WHERE id = 'run'`);
  await expect(
    db.query('SELECT COUNT(*) AS count FROM automation_run_events'),
  ).resolves.toEqual([{ count: 0 }]);
});
