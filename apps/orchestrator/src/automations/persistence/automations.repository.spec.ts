import { it, expect, beforeEach, afterEach } from 'vitest';
import { SerializedSqliteDataSource } from '../../database/serialized-sqlite-data-source';
import { Automation } from '../entities/automation.entity';
import { AutomationTrigger } from '../entities/automation-trigger.entity';
import { AutomationsRepository } from './automations.repository';
import { openTestDatabase } from '../../database/testing/open-test-database';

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
  db = await openTestDatabase([Automation, AutomationTrigger]);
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
