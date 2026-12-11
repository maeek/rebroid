import type { QueryRunner } from 'typeorm';

export async function createWorkflowWebhookSchema(db: QueryRunner) {
  await db.query(`CREATE TABLE workflow_webhooks (
    id TEXT PRIMARY KEY, ownerUserId TEXT NOT NULL, name TEXT NOT NULL,
    digest TEXT NOT NULL UNIQUE, enabled INTEGER NOT NULL DEFAULT 1,
    generation INTEGER NOT NULL DEFAULT 1, lastTriggeredAt INTEGER, expiresAt INTEGER, sealedCapability TEXT,
    allowedMethodsJson TEXT NOT NULL DEFAULT '["POST"]'
  )`);
  await db.query(
    'CREATE INDEX workflow_webhooks_owner ON workflow_webhooks(ownerUserId)',
  );
  await db.query(`CREATE TABLE workflow_webhook_listeners (
    id TEXT PRIMARY KEY, endpointId TEXT NOT NULL REFERENCES workflow_webhooks(id) ON DELETE CASCADE,
    workflowId TEXT NOT NULL REFERENCES automations(id) ON DELETE CASCADE,
    targetDeviceId TEXT NOT NULL, definitionHash TEXT NOT NULL, configJson TEXT NOT NULL,
    revision INTEGER NOT NULL DEFAULT 1, inputSecretsJson TEXT NOT NULL
  )`);
  await db.query(
    'CREATE INDEX workflow_webhook_listeners_endpoint ON workflow_webhook_listeners(endpointId)',
  );
  // Workflow deletion cascades to its listeners through this key.
  await db.query(
    'CREATE INDEX workflow_webhook_listeners_workflow ON workflow_webhook_listeners(workflowId)',
  );
  await db.query(`CREATE TABLE workflow_webhook_deliveries (
    id TEXT PRIMARY KEY, endpointId TEXT NOT NULL REFERENCES workflow_webhooks(id) ON DELETE CASCADE,
    ownerUserId TEXT NOT NULL, requestId TEXT NOT NULL, createdAt INTEGER NOT NULL, requestKey TEXT, fingerprint TEXT,
    outcomesJson TEXT NOT NULL, UNIQUE(endpointId, requestKey)
  )`);
  await db.query(
    'CREATE INDEX workflow_webhook_deliveries_timestamp ON workflow_webhook_deliveries(createdAt)',
  );
  await db.query(
    'CREATE INDEX workflow_webhook_deliveries_recent ON workflow_webhook_deliveries(endpointId, createdAt)',
  );
  await db.query(
    'CREATE INDEX workflow_webhook_deliveries_owner ON workflow_webhook_deliveries(ownerUserId, createdAt)',
  );
}
