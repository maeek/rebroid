import { storedDefinitionJson } from '../testing/stored-definition-json';
import { SerializedSqliteDataSource } from '../../database/serialized-sqlite-data-source';
import { orchestratorMigrations } from '../../database/migrations';
import { SerialQueue } from '../../common/serial-queue';
import { Automation } from '../entities/automation.entity';
import { hashWebhookValue } from '../webhooks/workflow-webhook';
import { WorkflowWebhooksRepository } from './workflow-webhooks.repository';
import type { ListenerWrite } from './workflow-webhook-records';

const previousKeyring = process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS;
let db: SerializedSqliteDataSource;
let repo: WorkflowWebhooksRepository;
let workflow: Automation;

beforeEach(async () => {
  process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS = '03'.repeat(32);
  db = await new SerializedSqliteDataSource({
    type: 'better-sqlite3',
    database: ':memory:',
    entities: [Automation],
    migrations: orchestratorMigrations,
    migrationsRun: true,
  }).initialize();
  repo = new WorkflowWebhooksRepository(db, new SerialQueue());
  workflow = await db.getRepository(Automation).save({
    ownerUserId: 'owner',
    name: 'Release',
    description: null,
    definitionJson: storedDefinitionJson(),
  });
});

afterEach(async () => {
  await db.destroy();
  if (previousKeyring === undefined)
    delete process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS;
  else process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS = previousKeyring;
});

const listenerWrite = (listenerId = 'listener-1'): ListenerWrite => ({
  listenerId,
  config: {
    workflowId: workflow.id,
    targetDeviceId: 'phone',
    startPolicy: 'require-running',
    mappings: { tag: '/tag' },
  },
  target: { kind: 'device', id: 'phone' },
  definitionHash: hashWebhookValue(workflow.definitionJson),
  inputSecretsJson: '{"token":"sealed"}',
  workflowRevision: workflow.inputRevision ?? 0,
});

const endpointRow = async (id: string) => {
  const [row] = await db.query<
    Array<{ generation: number; digest: string; enabled: number }>
  >('SELECT generation,digest,enabled FROM workflow_webhooks WHERE id=?', [id]);
  return row;
};

describe('WorkflowWebhooksRepository', () => {
  it('creates an endpoint whose sealed capability authorizes deliveries and can be copied again', async () => {
    const { endpoint, capability } = await repo.create('owner', 'Release', {
      allowedMethods: ['PUT', 'POST'],
    });

    expect(endpoint).toMatchObject({
      name: 'Release',
      enabled: true,
      allowedMethods: ['POST', 'PUT'],
      expiresAt: null,
      listeners: [],
    });
    expect(await repo.copyUrl('owner', endpoint.id)).toEqual({ capability });
    await expect(repo.copyUrl('other', endpoint.id)).rejects.toThrow(
      'Webhook not found.',
    );
    const authorized = await repo.transaction((manager) =>
      repo.authorize(manager, hashWebhookValue(capability), 'PUT'),
    );
    expect(authorized).toMatchObject({ id: endpoint.id, ownerUserId: 'owner' });
  });

  it('rejects disallowed methods with the allowed list, and unknown, disabled or expired endpoints', async () => {
    const { endpoint, capability } = await repo.create('owner', 'Release');
    const digest = hashWebhookValue(capability);
    const authorize = (method: string, value = digest) =>
      repo.transaction((manager) => repo.authorize(manager, value, method));

    await expect(authorize('GET')).rejects.toMatchObject({
      status: 405,
      response: {
        code: 'webhook_method_not_allowed',
        allowedMethods: ['POST'],
      },
    });
    await expect(authorize('POST', 'unknown')).rejects.toThrow(
      'Webhook unavailable.',
    );
    await repo.setEnabled('owner', endpoint.id, false);
    await expect(authorize('POST')).rejects.toThrow('Webhook unavailable.');
    await repo.setEnabled('owner', endpoint.id, true);
    await db.query('UPDATE workflow_webhooks SET expiresAt=? WHERE id=?', [
      Date.now() - 1,
      endpoint.id,
    ]);
    await expect(authorize('POST')).rejects.toThrow('Webhook unavailable.');
  });

  it('bumps the generation only when access settings change and refuses past expiries', async () => {
    const { endpoint, capability } = await repo.create('owner', 'Release');
    const start = (await endpointRow(endpoint.id)).generation;

    await repo.rename('owner', endpoint.id, 'Renamed');
    await repo.updateSettings('owner', endpoint.id, {
      allowedMethods: ['POST'],
    });
    await repo.setEnabled('owner', endpoint.id, true);
    expect((await endpointRow(endpoint.id)).generation).toBe(start);

    const expiresAt = new Date(Date.now() + 60_000).toISOString();
    const updated = await repo.updateSettings('owner', endpoint.id, {
      allowedMethods: ['GET', 'POST'],
      expiresAt,
    });
    expect(updated).toMatchObject({
      name: 'Renamed',
      allowedMethods: ['GET', 'POST'],
      expiresAt,
    });
    expect((await endpointRow(endpoint.id)).generation).toBe(start + 1);
    await repo.setEnabled('owner', endpoint.id, false);
    expect(await endpointRow(endpoint.id)).toMatchObject({
      generation: start + 2,
      enabled: 0,
    });

    await expect(
      repo.updateSettings('owner', endpoint.id, {
        expiresAt: new Date(Date.now() - 1000).toISOString(),
      }),
    ).rejects.toThrow('Choose a future webhook expiry.');

    const rotated = await repo.rotate('owner', endpoint.id);
    expect(rotated.capability).not.toBe(capability);
    expect(await endpointRow(endpoint.id)).toMatchObject({
      generation: start + 3,
      digest: hashWebhookValue(rotated.capability),
    });
    await expect(repo.rename('other', endpoint.id, 'Taken')).rejects.toThrow(
      'Webhook not found.',
    );
  });

  it('limits endpoints per owner', async () => {
    for (let index = 0; index < 100; index += 1)
      await db.query(
        "INSERT INTO workflow_webhooks(id,ownerUserId,name,digest,allowedMethodsJson) VALUES(?,'owner','Bulk',?,'[\"POST\"]')",
        [`bulk-${index}`, `digest-${index}`],
      );

    await expect(repo.create('owner', 'One more')).rejects.toThrow(
      'Webhook endpoint limit reached.',
    );
    await expect(repo.create('other', 'Allowed')).resolves.toBeDefined();
  });

  it('adds, reads, updates and removes listeners with revision checks', async () => {
    const { endpoint } = await repo.create('owner', 'Release');

    const added = await repo.addListener('owner', endpoint.id, listenerWrite());
    expect(added.listeners).toEqual([
      expect.objectContaining({
        id: 'listener-1',
        revision: 1,
        workflowId: workflow.id,
        configuredSecrets: ['token'],
        needsReview: false,
      }),
    ]);
    expect(added.affectedWorkflows).toEqual(['Release']);

    const stored = await repo.getListener('owner', endpoint.id, 'listener-1');
    expect(stored).toMatchObject({
      id: 'listener-1',
      revision: 1,
      inputSecretsJson: '{"token":"sealed"}',
      mappings: { tag: '/tag' },
    });
    await expect(
      repo.getListener('other', endpoint.id, 'listener-1'),
    ).rejects.toThrow('Listener unavailable.');

    await expect(
      repo.addListener('owner', endpoint.id, {
        ...listenerWrite('stale'),
        workflowRevision: 99,
      }),
    ).rejects.toMatchObject({
      response: { code: 'webhook_workflow_changed' },
    });

    const update = {
      ...listenerWrite(),
      config: { ...listenerWrite().config, targetDeviceId: 'tablet' },
      inputSecretsJson: '{}',
    };
    const updated = await repo.updateListener('owner', endpoint.id, {
      ...update,
      revision: 1,
    });
    expect(updated.listeners[0]).toMatchObject({
      targetDeviceId: 'tablet',
      revision: 2,
      configuredSecrets: [],
    });
    await expect(
      repo.updateListener('owner', endpoint.id, { ...update, revision: 1 }),
    ).rejects.toThrow('Listener changed. Reload before saving.');

    await db.query('UPDATE automations SET definitionJson=? WHERE id=?', [
      '{"spec":{"changed":true}}',
      workflow.id,
    ]);
    expect(
      (await repo.get('owner', endpoint.id)).listeners[0].needsReview,
    ).toBe(true);

    const removed = await repo.removeListener(
      'owner',
      endpoint.id,
      'listener-1',
    );
    expect(removed.listeners).toEqual([]);
  });

  it('limits listeners per endpoint', async () => {
    const { endpoint } = await repo.create('owner', 'Release');
    for (let index = 0; index < 16; index += 1)
      await repo.addListener('owner', endpoint.id, listenerWrite(`l-${index}`));

    await expect(
      repo.addListener('owner', endpoint.id, listenerWrite('extra')),
    ).rejects.toThrow('Webhook listener limit reached.');
  });

  it('lists endpoints and summaries for one owner in creation order', async () => {
    const first = await repo.create('owner', 'First');
    const second = await repo.create('owner', 'Second');
    await repo.create('other', 'Foreign');
    await repo.addListener('owner', first.endpoint.id, listenerWrite());

    expect((await repo.list('owner')).map(({ name }) => name)).toEqual([
      'First',
      'Second',
    ]);
    expect(await repo.listSummaries('owner')).toEqual([
      {
        id: first.endpoint.id,
        name: 'First',
        enabled: true,
        expiresAt: null,
        lastTriggeredAt: null,
        listenerCount: 1,
        affectedWorkflows: ['Release'],
      },
      {
        id: second.endpoint.id,
        name: 'Second',
        enabled: true,
        expiresAt: null,
        lastTriggeredAt: null,
        listenerCount: 0,
        affectedWorkflows: [],
      },
    ]);
  });

  it('checks the current grant against endpoint generation, listener revision and workflow', async () => {
    const { endpoint, capability } = await repo.create('owner', 'Release');
    await repo.addListener('owner', endpoint.id, listenerWrite());
    const row = await repo.transaction((manager) =>
      repo.authorize(manager, hashWebhookValue(capability), 'POST'),
    );
    const listener = await repo.getListener('owner', endpoint.id, 'listener-1');
    const bindings = await repo.transaction((manager) =>
      repo.listenerBindings(manager, row),
    );
    expect(bindings.get('listener-1')).toMatchObject({
      revision: 1,
      definitionJson: workflow.definitionJson,
    });

    await expect(
      repo.assertCurrent(row, listener, workflow),
    ).resolves.toBeUndefined();
    await expect(
      repo.assertCurrent(row, listener, {
        ...workflow,
        definitionJson: storedDefinitionJson({ metadata: { name: 'Other' } }),
      }),
    ).rejects.toThrow('The workflow binding changed.');
    await repo.updateSettings('owner', endpoint.id, {
      allowedMethods: ['GET', 'POST'],
    });
    await expect(repo.assertCurrent(row, listener, workflow)).rejects.toThrow(
      'Webhook authorization changed.',
    );
  });

  it('records deliveries, replays idempotency keys and enforces the delivery budget', async () => {
    const { endpoint } = await repo.create('owner', 'Release');
    const outcomes = [
      {
        listenerId: 'listener-1',
        workflowId: workflow.id,
        status: 'queued' as const,
        runId: 'run-1',
      },
      {
        listenerId: 'listener-2',
        workflowId: 'other-workflow',
        status: 'queued' as const,
      },
    ];
    await repo.transaction((manager) =>
      repo.record(manager, {
        id: 'delivery-1',
        endpointId: endpoint.id,
        owner: 'owner',
        requestId: 'request-1',
        key: 'key-1',
        fingerprint: 'fingerprint-1',
        outcomes,
      }),
    );

    await expect(
      repo.transaction((manager) =>
        repo.replay(manager, endpoint.id, 'key-1', 'fingerprint-1'),
      ),
    ).resolves.toBe('delivery-1');
    await expect(
      repo.transaction((manager) =>
        repo.replay(manager, endpoint.id, null, 'fingerprint-1'),
      ),
    ).resolves.toBeUndefined();
    await expect(
      repo.transaction((manager) =>
        repo.replay(manager, endpoint.id, 'key-1', 'different'),
      ),
    ).rejects.toThrow('already used with a different payload');

    expect(await repo.deliveries('owner', endpoint.id)).toEqual([
      expect.objectContaining({ id: 'delivery-1', outcomes }),
    ]);
    expect(await repo.workflowDeliveries('owner', workflow.id)).toEqual([
      expect.objectContaining({
        id: 'delivery-1',
        endpointName: 'Release',
        outcomes: [outcomes[0]],
      }),
    ]);
    expect(
      (await repo.listSummaries('owner'))[0].lastTriggeredAt,
    ).not.toBeNull();

    for (let index = 0; index < 59; index += 1)
      await db.query(
        'INSERT INTO workflow_webhook_deliveries(id,endpointId,ownerUserId,requestId,createdAt,outcomesJson) VALUES(?,?,?,?,?,?)',
        [`bulk-${index}`, endpoint.id, 'owner', 'request', Date.now(), '[]'],
      );
    await expect(
      repo.transaction((manager) => repo.checkBudget(manager, 'owner')),
    ).rejects.toMatchObject({ status: 429 });
  });

  it('prunes deliveries older than a day and refuses to record for an expired endpoint', async () => {
    const { endpoint } = await repo.create('owner', 'Release');
    await db.query(
      'INSERT INTO workflow_webhook_deliveries(id,endpointId,ownerUserId,requestId,createdAt,outcomesJson) VALUES(?,?,?,?,?,?)',
      [
        'old',
        endpoint.id,
        'owner',
        'request',
        Date.now() - 25 * 60 * 60 * 1000,
        '[]',
      ],
    );
    const record = (id: string) =>
      repo.transaction((manager) =>
        repo.record(manager, {
          id,
          endpointId: endpoint.id,
          owner: 'owner',
          requestId: id,
          key: null,
          fingerprint: null,
          outcomes: [],
        }),
      );

    await record('fresh');
    expect(
      await db.query('SELECT id FROM workflow_webhook_deliveries ORDER BY id'),
    ).toEqual([{ id: 'fresh' }]);

    await db.query('UPDATE workflow_webhooks SET expiresAt=? WHERE id=?', [
      Date.now() - 1,
      endpoint.id,
    ]);
    await expect(record('late')).rejects.toThrow('Webhook unavailable.');
    expect(
      await db.query('SELECT id FROM workflow_webhook_deliveries ORDER BY id'),
    ).toEqual([{ id: 'fresh' }]);
  });

  it('fails loudly on malformed stored JSON', async () => {
    const { endpoint } = await repo.create('owner', 'Release');
    await db.query(
      'UPDATE workflow_webhooks SET allowedMethodsJson=? WHERE id=?',
      ['["TRACE"]', endpoint.id],
    );
    await expect(repo.get('owner', endpoint.id)).rejects.toThrow(
      'Stored webhook allowed methods has an invalid shape.',
    );
    await db.query(
      'UPDATE workflow_webhooks SET allowedMethodsJson=? WHERE id=?',
      ['not json', endpoint.id],
    );
    await expect(repo.get('owner', endpoint.id)).rejects.toThrow(
      'Stored webhook allowed methods is not valid JSON.',
    );
  });

  it('removes an endpoint with its listeners', async () => {
    const { endpoint } = await repo.create('owner', 'Release');
    await repo.addListener('owner', endpoint.id, listenerWrite());

    await expect(repo.remove('other', endpoint.id)).rejects.toThrow(
      'Webhook not found.',
    );
    expect(await repo.remove('owner', endpoint.id)).toEqual({
      id: endpoint.id,
    });
    expect(
      await db.query(
        'SELECT count(*) AS count FROM workflow_webhook_listeners',
      ),
    ).toEqual([{ count: 0 }]);
  });
});
