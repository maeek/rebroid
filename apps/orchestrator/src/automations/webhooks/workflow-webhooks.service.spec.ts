import { storedDefinitionJson } from '../testing/stored-definition-json';
import type { AutomationDefinition } from '@rebroid/core/automation/definition';
import { assertTargetRuns } from '../runner/assert-target-runs';
import { needsOf } from '../testing/command-registry';
import { androidWorkflowTargets } from '../../android-apps/testing/android-workflow-targets';
import { InstanceAdmissionService } from '../../instance-admission/instance-admission.service';
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { ForbiddenException, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SerializedSqliteDataSource } from '../../database/serialized-sqlite-data-source';
import { orchestratorMigrations } from '../../database/migrations';
import { SerialQueue } from '../../common/serial-queue';
import { Automation } from '../entities/automation.entity';
import { AutomationRun } from '../entities/automation-run.entity';
import { AutomationRunEvent } from '../entities/automation-run-event.entity';
import { AutomationsRepository } from '../persistence/automations.repository';
import { WorkflowWebhooksRepository } from '../persistence/workflow-webhooks.repository';
import { AutomationRunEventsRepository } from '../persistence/automation-run-events.repository';
import { AutomationRunEventBus } from '../events/automation-run-event-bus.service';
import { WorkflowWebhooksService } from './workflow-webhooks.service';
import { mapDeliveryInputs, webhookSettingsSchema } from './workflow-webhook';

const previousKeyring = process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS;
beforeEach(() => {
  process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS = '02'.repeat(32);
});
afterEach(() => {
  if (previousKeyring === undefined)
    delete process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS;
  else process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS = previousKeyring;
});

const fixture = async ({
  steps = [] as unknown[],
  inputs = [
    { key: 'tag', type: 'text', required: true, default: 'approved-default' },
  ] as unknown[],
  definitionJson = storedDefinitionJson({
    metadata: { name: 'Release' },
    spec: { steps, inputs },
  }),
  features = { assertEnabled: (() => {}) as (feature: string) => void },
  admission = new InstanceAdmissionService(),
} = {}) => {
  const db = await new SerializedSqliteDataSource({
    type: 'better-sqlite3',
    database: ':memory:',
    entities: [Automation, AutomationRun, AutomationRunEvent],
    migrations: orchestratorMigrations,
    migrationsRun: true,
  }).initialize();
  const repo = new WorkflowWebhooksRepository(db, new SerialQueue());
  const workflows = new AutomationsRepository(db.getRepository(Automation));
  const workflow = await workflows.save(
    workflows.create({
      ownerUserId: 'owner',
      name: 'Release',
      definitionJson,
    }),
  );
  const writer = new AutomationRunEventsRepository(
    db.getRepository(AutomationRunEvent),
    db,
    {} as never,
    androidWorkflowTargets(),
    new SerialQueue(),
  );
  const runner = {
    dispatchCommittedRun: jest.fn(),
    validateBoundFields: jest.fn(),
    refusalOf: () => undefined,
    assertRunsOn: (kind: 'device', definition: AutomationDefinition) =>
      assertTargetRuns({ kind, noun: 'a device' }, definition, { needsOf }),
  };
  const auth = { assertAllowed: jest.fn(async () => ({})) };
  const service = new WorkflowWebhooksService(
    repo,
    workflows,
    { assertOwnerAccess: async () => ({ offer: 'device' }) } as never,
    auth as never,
    features as never,
    writer,
    new AutomationRunEventBus(writer, { publish: jest.fn() }),
    runner as never,
    new ConfigService({ app: { sharedSecret: 'test-key' } }),
    admission,
    androidWorkflowTargets(),
  );
  const { endpoint, capability } = await repo.create('owner', 'Release');
  const listen = (target: string) =>
    service.addListener('owner', endpoint.id, {
      workflowRevision: workflow.inputRevision!,
      workflowId: workflow.id,
      targetDeviceId: target,
      startPolicy: 'require-running',
      mappings: { tag: '/release/tag' },
    });
  return {
    db,
    repo,
    workflow,
    service,
    endpoint,
    capability,
    listen,
    runner,
    auth,
  };
};

it('records each listener outcome, reserves each free target once and replays the original delivery across edits', async () => {
  const { db, repo, service, endpoint, capability, listen, runner } =
    await fixture();
  try {
    await listen('first');
    await listen('first');
    await listen('second');
    const body = JSON.stringify({ release: { tag: 'marker-value' } });
    const [a, b] = await Promise.all([
      service.deliver(capability, body, 'one'),
      service.deliver(capability, body, 'one'),
    ]);
    expect(a).toEqual(b);
    expect(
      await db.query(
        'SELECT DISTINCT webhookEndpointId,webhookDeliveryId FROM automation_runs',
      ),
    ).toEqual([
      { webhookEndpointId: endpoint.id, webhookDeliveryId: a.deliveryId },
    ]);
    expect(runner.dispatchCommittedRun).toHaveBeenCalledTimes(2);
    const history = await repo.deliveries('owner', endpoint.id);
    expect(history[0].outcomes.map((item) => item.status)).toEqual([
      'queued',
      'target_busy',
      'queued',
    ]);
    expect(
      await db.query('SELECT count(*) AS count FROM automation_run_events'),
    ).toEqual([{ count: 2 }]);
    expect(
      JSON.stringify(
        await db.query('SELECT * FROM workflow_webhook_deliveries'),
      ),
    ).not.toContain('marker-value');
    await listen('later');
    await expect(service.deliver(capability, body, 'one')).resolves.toEqual(a);
    await expect(service.deliver(capability, '{}', 'one')).rejects.toThrow(
      'different payload',
    );
    expect(runner.dispatchCommittedRun).toHaveBeenCalledTimes(2);
    const rotated = await repo.rotate('owner', endpoint.id);
    await expect(service.deliver(capability, body, 'one')).rejects.toThrow(
      'unavailable',
    );
    const options = runner.dispatchCommittedRun.mock.calls[0][2] as {
      assertWebhookGrant: () => Promise<void>;
    };
    await expect(options.assertWebhookGrant()).rejects.toThrow('changed');
    await expect(
      service.deliver(rotated.capability, body, 'one'),
    ).resolves.toEqual(a);
    await expect(repo.deliveries('other', endpoint.id)).rejects.toThrow(
      'not found',
    );
  } finally {
    await db.destroy();
  }
});

it('preserves the workflow and target of a skipped delivery after disconnection and isolates the owning account', async () => {
  const { db, workflow, service, repo, endpoint, capability, listen } =
    await fixture();
  try {
    const connected = await listen('lab-b');
    await service.deliver(capability, '');
    await repo.removeListener('owner', endpoint.id, connected.listeners[0].id);
    const evidence = await repo.workflowDeliveries('owner', workflow.id);
    expect(evidence).toMatchObject([
      {
        endpointId: endpoint.id,
        outcomes: [
          {
            workflowId: workflow.id,
            targetDeviceId: 'lab-b',
            status: 'invalid_inputs',
          },
        ],
      },
    ]);
    expect(await repo.workflowDeliveries('other', workflow.id)).toEqual([]);
    expect(await repo.workflowDeliveries('owner', 'other-workflow')).toEqual(
      [],
    );
  } finally {
    await db.destroy();
  }
});

it('accepts empty deliveries, isolates missing inputs, and rolls back admissions if the delivery cannot commit', async () => {
  const { db, repo, service, endpoint, capability, listen, runner } =
    await fixture();
  try {
    await service.deliver(capability, '');
    expect((await repo.deliveries('owner', endpoint.id))[0].outcomes).toEqual(
      [],
    );
    await listen('first');
    await service.deliver(capability, '');
    expect(
      (await repo.deliveries('owner', endpoint.id))[0].outcomes[0].status,
    ).toBe('invalid_inputs');
    await db.query(
      "CREATE TRIGGER reject_delivery BEFORE INSERT ON workflow_webhook_deliveries BEGIN SELECT RAISE(ABORT,'write failed'); END",
    );
    await expect(
      service.deliver(capability, '{"release":{"tag":"v1"}}'),
    ).rejects.toThrow('write failed');
    expect(runner.dispatchCommittedRun).not.toHaveBeenCalled();
    expect(await db.query('SELECT * FROM automation_runs')).toEqual([]);
    expect(await db.query('SELECT * FROM automation_run_events')).toEqual([]);
    await repo.setEnabled('owner', endpoint.id, false);
    await expect(service.deliver(capability, '')).rejects.toThrow(
      'unavailable',
    );
  } finally {
    await db.destroy();
  }
});

it('lists ordered listeners across owned endpoints with one listener query', async () => {
  const { db, repo, workflow, endpoint, listen } = await fixture();
  try {
    await listen('first');
    await listen('second');
    await repo.create('owner', 'Empty');
    const other = await repo.create('other', 'Private');
    const privateWorkflow = await db.getRepository(Automation).save({
      ownerUserId: 'other',
      name: 'Private',
      definitionJson: workflow.definitionJson,
    });
    await repo.addListener('other', other.endpoint.id, {
      listenerId: 'private-listener',
      config: {
        workflowId: privateWorkflow.id,
        targetDeviceId: 'private-target',
        startPolicy: 'require-running',
        mappings: {},
      },
      target: { kind: 'device', id: 'private-target' },
      definitionHash: 'unused',
      inputSecretsJson: '{}',
      workflowRevision: privateWorkflow.inputRevision!,
    });
    const queries = jest.spyOn(db.logger, 'logQuery');
    const endpoints = await repo.list('owner');
    expect(
      queries.mock.calls.filter(([sql]) => sql.startsWith('SELECT')),
    ).toHaveLength(2);
    expect(endpoints.map((item) => item.name)).toEqual(['Release', 'Empty']);
    expect(endpoints[0].id).toBe(endpoint.id);
    expect(endpoints[0].listeners.map((item) => item.targetDeviceId)).toEqual([
      'first',
      'second',
    ]);
    expect(endpoints[1].listeners).toEqual([]);
  } finally {
    await db.destroy();
  }
});

it('lists owner summaries, fetches one detail, and retains the last accepted delivery after pruning', async () => {
  const { db, repo, endpoint, capability, service, listen } = await fixture();
  try {
    const other = await repo.create('other', 'Private');
    const withListener = await listen('first');
    const summary = {
      id: endpoint.id,
      name: endpoint.name,
      enabled: true,
      listenerCount: 1,
      affectedWorkflows: ['Release'],
      expiresAt: null,
      lastTriggeredAt: null,
    };
    expect(await repo.listSummaries('owner')).toEqual([summary]);
    expect(await repo.get('owner', endpoint.id)).toEqual(withListener);
    await expect(repo.get('owner', other.endpoint.id)).rejects.toThrow(
      'not found',
    );
    const clock = jest.spyOn(Date, 'now');
    try {
      const first = Date.UTC(2026, 0, 1);
      const latest = first + 1000;
      clock.mockReturnValue(first);
      await service.deliver(capability, '', 'one');
      clock.mockReturnValue(latest);
      await service.deliver(capability, '', 'two');
      clock.mockReturnValue(latest + 1000);
      await service.deliver(capability, '', 'two');
      await expect(service.deliver(capability, 'not json')).rejects.toThrow(
        'JSON',
      );
      const expected = [
        { ...summary, lastTriggeredAt: new Date(latest).toISOString() },
      ];
      expect(await repo.listSummaries('owner')).toEqual(expected);
      expect(await repo.get('owner', endpoint.id)).toMatchObject({
        allowedMethods: ['POST'],
        expiresAt: null,
      });
      clock.mockReturnValue(latest + 86400001);
      await service.deliver(other.capability, '');
      expect(await repo.deliveries('owner', endpoint.id)).toEqual([]);
    } finally {
      clock.mockRestore();
    }
  } finally {
    await db.destroy();
  }
});

it('recovers only the owner’s current encrypted URL and retires the old URL on rotation', async () => {
  const { db, repo, endpoint, capability, service } = await fixture();
  try {
    expect(await repo.copyUrl('owner', endpoint.id)).toEqual({ capability });
    await expect(repo.copyUrl('other', endpoint.id)).rejects.toThrow(
      'not found',
    );
    await expect(repo.rename('other', endpoint.id, 'Foreign')).rejects.toThrow(
      'not found',
    );
    const before = await db.query(
      'SELECT * FROM workflow_webhooks WHERE id=?',
      [endpoint.id],
    );
    expect(JSON.stringify(before)).not.toContain(capability);
    const renamed = await repo.rename('owner', endpoint.id, 'Renamed');
    expect(renamed.name).toBe('Renamed');
    expect(await repo.copyUrl('owner', endpoint.id)).toEqual({ capability });
    expect(
      JSON.stringify([
        renamed,
        await repo.list('owner'),
        await repo.get('owner', endpoint.id),
        await repo.listSummaries('owner'),
      ]),
    ).not.toContain(capability);
    await service.deliver(capability, '');
    const rotated = await repo.rotate('owner', endpoint.id);
    expect(rotated.capability).not.toEqual(capability);
    expect(await repo.copyUrl('owner', endpoint.id)).toEqual({
      capability: rotated.capability,
    });
    await expect(service.deliver(capability, '')).rejects.toThrow(
      'unavailable',
    );
    const [old] = before as { sealedCapability: string }[];
    await db.query(
      'UPDATE workflow_webhooks SET sealedCapability=? WHERE id=?',
      [old.sealedCapability, endpoint.id],
    );
    await expect(repo.copyUrl('owner', endpoint.id)).rejects.toThrow(
      'could not be opened',
    );
  } finally {
    await db.destroy();
  }
});

it('provisions on demand, preserves missing or invalid keyrings protecting encrypted rows and keeps loaded keys', async () => {
  const { db, repo, endpoint } = await fixture();
  const temp = await mkdtemp(join(tmpdir(), 'rebroid-webhook-keyring-'));
  const keyfile = join(temp, 'workflow-secrets', 'input-keys');
  const previousFile = process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS_FILE;
  const previousMode = process.env.NODE_ENV;
  const unavailable = {
    status: 503,
    response: { code: 'webhook_key_unavailable' },
  };
  try {
    delete process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS;
    delete process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS_FILE;
    process.env.NODE_ENV = 'production';
    await expect(repo.rotate('owner', endpoint.id)).rejects.toMatchObject(
      unavailable,
    );
    process.env.NODE_ENV = 'development';
    process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS_FILE = keyfile;
    // The sealed URL from the fixture must not be stranded by a new key.
    await expect(repo.rotate('owner', endpoint.id)).rejects.toMatchObject(
      unavailable,
    );
    await expect(stat(keyfile)).rejects.toMatchObject({ code: 'ENOENT' });
    await mkdir(dirname(keyfile), { recursive: true });
    await writeFile(keyfile, 'invalid');
    await expect(repo.rotate('owner', endpoint.id)).rejects.toMatchObject(
      unavailable,
    );
    expect(await readFile(keyfile, 'utf8')).toBe('invalid');
    await rm(keyfile);
    await db.query(
      'UPDATE workflow_webhooks SET sealedCapability=NULL WHERE id=?',
      [endpoint.id],
    );
    const rotated = await repo.rotate('owner', endpoint.id);
    expect((await stat(keyfile)).mode & 0o777).toBe(0o600);
    expect(await repo.copyUrl('owner', endpoint.id)).toEqual({
      capability: rotated.capability,
    });
    // Keys loaded once stay in use when the file later becomes unreadable.
    await rm(keyfile);
    await repo.create('owner', 'Second');
    const again = await repo.rotate('owner', endpoint.id);
    expect(await repo.copyUrl('owner', endpoint.id)).toEqual({
      capability: again.capability,
    });
    await expect(stat(keyfile)).rejects.toMatchObject({ code: 'ENOENT' });
  } finally {
    if (previousFile === undefined)
      delete process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS_FILE;
    else process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS_FILE = previousFile;
    if (previousMode === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousMode;
    await db.destroy();
    await rm(temp, { recursive: true, force: true });
  }
});

it('checks allowed methods before admission and replay, and separates request fingerprints', async () => {
  const { db, repo, endpoint, capability, service } = await fixture();
  const send = (method: string) =>
    service.deliver(capability, '', 'shared-key', undefined, method);
  try {
    expect(endpoint.allowedMethods).toEqual(['POST']);
    await send('POST');
    for (const method of ['GET', 'HEAD', 'OPTIONS']) {
      await expect(send(method)).rejects.toMatchObject({
        status: 405,
        response: { allowedMethods: ['POST'] },
      });
    }
    await repo.updateSettings('owner', endpoint.id, {
      allowedMethods: ['GET', 'DELETE'],
    });
    await expect(send('POST')).rejects.toMatchObject({ status: 405 });
    await expect(send('GET')).rejects.toThrow('different payload');
    const first = await service.deliver(
      capability,
      '',
      'new-key',
      undefined,
      'GET',
    );
    expect(
      await service.deliver(capability, '', 'new-key', undefined, 'GET'),
    ).toEqual(first);
    await expect(
      service.deliver(capability, '', 'new-key', undefined, 'DELETE'),
    ).rejects.toThrow('different payload');
    expect(await repo.deliveries('owner', endpoint.id)).toHaveLength(2);
    for (const settings of [
      {},
      { allowedMethods: [] },
      { allowedMethods: ['POST', 'POST'] },
      { allowedMethods: ['HEAD'] },
      { allowedMethods: ['OPTIONS'] },
    ])
      expect(webhookSettingsSchema.safeParse(settings).success).toBe(false);
  } finally {
    await db.destroy();
  }
});

it('expires deliveries and queued grants at the deadline, and allows explicit extension and removal', async () => {
  const { db, repo, runner, service, workflow } = await fixture();
  const clock = jest.spyOn(Date, 'now');
  try {
    const start = Date.UTC(2026, 11, 1, 0, 0, 0);
    clock.mockReturnValue(start);
    const expiry = new Date(start + 60_000).toISOString();
    const { endpoint, capability } = await repo.create('owner', 'Temporary', {
      allowedMethods: ['POST', 'GET'],
      expiresAt: '2026-12-01T01:01:00+01:00',
    });
    expect(endpoint.expiresAt).toBe(expiry);
    await service.addListener('owner', endpoint.id, {
      workflowRevision: workflow.inputRevision!,
      workflowId: workflow.id,
      targetDeviceId: 'target',
      startPolicy: 'require-running',
      mappings: { tag: '/tag' },
    });
    await service.deliver(capability, '{"tag":"ready"}', 'one');
    const { assertWebhookGrant } = runner.dispatchCommittedRun.mock
      .calls[0][2] as { assertWebhookGrant: () => Promise<void> };
    await assertWebhookGrant();
    clock.mockReturnValue(start + 60_000);
    await expect(
      service.deliver(capability, '{"tag":"ready"}', 'one'),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      service.deliver(capability, '', undefined, undefined, 'OPTIONS'),
    ).rejects.toMatchObject({ status: 404 });
    await expect(assertWebhookGrant()).rejects.toThrow('authorization changed');
    expect(
      (
        await repo.updateSettings('owner', endpoint.id, {
          allowedMethods: ['GET'],
        })
      ).expiresAt,
    ).toBe(expiry);
    const rotated = await repo.rotate('owner', endpoint.id);
    expect(rotated.endpoint.expiresAt).toBe(expiry);
    const extended = new Date(start + 120_000).toISOString();
    await expect(
      repo.updateSettings('owner', endpoint.id, { expiresAt: expiry }),
    ).rejects.toThrow('future');
    await expect(
      repo.updateSettings('owner', endpoint.id, { expiresAt: extended }),
    ).resolves.toMatchObject({ expiresAt: extended, allowedMethods: ['GET'] });
    await expect(
      service.deliver(rotated.capability, '', undefined, undefined, 'GET'),
    ).resolves.toHaveProperty('deliveryId');
    clock.mockReturnValue(start + 120_000);
    await repo.updateSettings('owner', endpoint.id, { expiresAt: null });
    expect(
      (await repo.listSummaries('owner')).find(
        (item) => item.id === endpoint.id,
      )?.expiresAt,
    ).toBeNull();
    await expect(
      service.deliver(rotated.capability, '', undefined, undefined, 'GET'),
    ).resolves.toHaveProperty('deliveryId');
    await expect(assertWebhookGrant()).rejects.toThrow('authorization changed');
  } finally {
    clock.mockRestore();
    await db.destroy();
  }
});

it('rejects a delivery that expires while listeners are being authorized', async () => {
  const { db, repo, workflow, service, auth, runner } = await fixture();
  const clock = jest.spyOn(Date, 'now');
  try {
    const start = Date.UTC(2026, 11, 1);
    clock.mockReturnValue(start);
    const { endpoint, capability } = await repo.create('owner', 'Short lived', {
      expiresAt: new Date(start + 1000).toISOString(),
    });
    await service.addListener('owner', endpoint.id, {
      workflowRevision: workflow.inputRevision!,
      workflowId: workflow.id,
      targetDeviceId: 'target',
      startPolicy: 'require-running',
      mappings: { tag: '/tag' },
    });
    auth.assertAllowed.mockImplementationOnce(async () => {
      clock.mockReturnValue(start + 1000);
      return {};
    });
    await expect(
      service.deliver(capability, '{"tag":"ready"}'),
    ).rejects.toMatchObject({ status: 404 });
    expect(await repo.deliveries('owner', endpoint.id)).toEqual([]);
    expect(runner.dispatchCommittedRun).not.toHaveBeenCalled();
  } finally {
    clock.mockRestore();
    await db.destroy();
  }
});

it('checks the workflow and listener revisions in the admission transaction', async () => {
  const {
    db,
    repo,
    workflow,
    service,
    endpoint,
    listen,
    capability,
    auth,
    runner,
  } = await fixture();
  try {
    await listen('first');
    auth.assertAllowed.mockImplementationOnce(async () => {
      await db
        .getRepository(Automation)
        .increment({ id: workflow.id }, 'inputRevision', 1);
      return {};
    });
    await service.deliver(capability, '{"release":{"tag":"v1"}}');
    const [delivery] = await repo.deliveries('owner', endpoint.id);
    expect(delivery.outcomes).toMatchObject([{ status: 'workflow_changed' }]);
    expect(runner.dispatchCommittedRun).not.toHaveBeenCalled();
  } finally {
    await db.destroy();
  }
});

it('maps escaped JSON Pointer tokens and rejects coercion', () => {
  expect(
    mapDeliveryInputs(
      { tag: '/nested/a~1b/~0tag', absent: '/constructor' },
      { nested: { 'a/b': { '~tag': 'v1' } } },
    ),
  ).toEqual({ tag: 'v1' });
  expect(() => mapDeliveryInputs({ tag: '/tag' }, { tag: 123 })).toThrow(
    'strings',
  );
});

it('logs unexpected authorization failures and still reports the listener unavailable', async () => {
  const { db, repo, service, endpoint, capability, listen, auth } =
    await fixture();
  const logged = jest
    .spyOn(Logger.prototype, 'error')
    .mockImplementation(() => undefined);
  try {
    await listen('first');
    auth.assertAllowed.mockRejectedValueOnce(
      new ForbiddenException('Workflow access was revoked.'),
    );
    await service.deliver(capability, '{"release":{"tag":"v1"}}', 'a');
    expect(logged).not.toHaveBeenCalled();

    auth.assertAllowed.mockRejectedValueOnce(
      new TypeError("Cannot read properties of undefined (reading 'kind')"),
    );
    await service.deliver(capability, '{"release":{"tag":"v2"}}', 'b');
    expect(logged).toHaveBeenCalledTimes(1);
    expect(logged.mock.calls[0][0]).toMatch(
      /Could not authorize webhook listener .+: Cannot read properties/,
    );

    const deliveries = await repo.deliveries('owner', endpoint.id);
    expect(
      deliveries.flatMap((delivery) =>
        delivery.outcomes.map((outcome) => outcome.status),
      ),
    ).toEqual(['unavailable', 'unavailable']);
  } finally {
    logged.mockRestore();
    await db.destroy();
  }
});

it('rechecks the actor, isolates denied listeners, and fences a changed workflow after admission', async () => {
  const {
    db,
    repo,
    workflow,
    service,
    endpoint,
    capability,
    listen,
    runner,
    auth,
  } = await fixture();
  try {
    await listen('first');
    await listen('second');
    auth.assertAllowed.mockRejectedValueOnce(new Error('permission removed'));
    await service.deliver(
      capability,
      '{"release":{"tag":"v1"}}',
      undefined,
      'request-a',
    );
    const [delivery] = await repo.deliveries('owner', endpoint.id);
    expect(delivery.outcomes.map((outcome) => outcome.status)).toEqual([
      'unavailable',
      'queued',
    ]);
    expect(
      await db.query(
        'SELECT requestId FROM workflow_webhook_deliveries WHERE id=?',
        [delivery.id],
      ),
    ).toEqual([{ requestId: 'request-a' }]);
    expect(runner.dispatchCommittedRun).toHaveBeenCalledTimes(1);
    const { assertWebhookGrant } = runner.dispatchCommittedRun.mock
      .calls[0][2] as { assertWebhookGrant: () => Promise<void> };
    await db.getRepository(Automation).update(workflow.id, {
      inputRevision: (workflow.inputRevision ?? 0) + 1,
    });
    await expect(assertWebhookGrant()).rejects.toThrow(
      'workflow binding changed',
    );
  } finally {
    await db.destroy();
  }
});

it('preserves untouched saved secrets, checks edit revisions, and keeps plaintext out of listener projections', async () => {
  const { db, repo, workflow, endpoint, service, capability, runner } =
    await fixture();
  const previous = process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS;
  process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS = '01'.repeat(32);
  try {
    const definition = JSON.parse(workflow.definitionJson) as {
      spec: { inputs: unknown[] };
    };
    definition.spec.inputs.push({ key: 'pin', type: 'secret', required: true });
    await db.getRepository(Automation).update(workflow.id, {
      definitionJson: storedDefinitionJson(definition),
    });
    const added = await service.addListener('owner', endpoint.id, {
      workflowRevision: workflow.inputRevision!,
      workflowId: workflow.id,
      targetDeviceId: 'target',
      startPolicy: 'require-running',
      mappings: {},
      values: { tag: 'fixed' },
      secretChanges: { pin: 'sensitive-marker' },
    });
    const listener = added.listeners[0];
    expect(listener.configuredSecrets).toEqual(['pin']);
    expect(JSON.stringify(added)).not.toContain('sensitive-marker');
    expect(
      JSON.stringify(
        await db.query('SELECT * FROM workflow_webhook_listeners'),
      ),
    ).not.toContain('sensitive-marker');
    const updated = await service.updateListener(
      'owner',
      endpoint.id,
      listener.id,
      {
        workflowRevision: workflow.inputRevision!,
        revision: 1,
        values: { tag: 'changed' },
      },
    );
    expect(updated.listeners[0]).toMatchObject({
      revision: 2,
      configuredSecrets: ['pin'],
    });
    await expect(
      service.updateListener('owner', endpoint.id, listener.id, {
        workflowRevision: workflow.inputRevision!,
        revision: 1,
        secretChanges: { pin: null },
      }),
    ).rejects.toThrow('changed');
    await service.deliver(capability, '');
    const options = runner.dispatchCommittedRun.mock.calls[0][2] as {
      inputs: Record<string, string>;
      assertWebhookGrant: () => Promise<void>;
    };
    expect(options.inputs).toEqual({ pin: 'sensitive-marker', tag: 'changed' });
    await service.updateListener('owner', endpoint.id, listener.id, {
      workflowRevision: workflow.inputRevision!,
      revision: 2,
      secretChanges: { pin: 'replacement' },
    });
    await expect(options.assertWebhookGrant()).rejects.toThrow('changed');
    await service.updateListener('owner', endpoint.id, listener.id, {
      workflowRevision: workflow.inputRevision!,
      revision: 3,
      secretChanges: { pin: null },
    });
    await service.deliver(capability, '');
    expect(
      (await repo.deliveries('owner', endpoint.id))[0].outcomes[0].status,
    ).toBe('invalid_inputs');
  } finally {
    if (previous === undefined)
      delete process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS;
    else process.env.WORKFLOW_INPUT_ENCRYPTION_KEYS = previous;
    await db.destroy();
  }
});

it('requires the reviewed workflow revision on listener creation and update, including concurrent edits during authorization', async () => {
  const { db, workflow, endpoint, service, repo, auth, listen } =
    await fixture();
  try {
    const revision = workflow.inputRevision!;
    const secretDefinition = JSON.parse(workflow.definitionJson) as {
      spec: { inputs: unknown[] };
    };
    secretDefinition.spec.inputs = [{ key: 'tag', type: 'secret' }];
    await db.getRepository(Automation).update(workflow.id, {
      definitionJson: storedDefinitionJson(secretDefinition),
    });
    const added = await listen('first');
    const listener = added.listeners[0];
    const previous = await repo.getListener('owner', endpoint.id, listener.id);
    // Keep the mapping key valid while changing its type.
    const reclassify = async () => {
      await db.getRepository(Automation).update(workflow.id, {
        inputRevision: revision + 1,
        definitionJson: workflow.definitionJson,
      });
      return {};
    };
    auth.assertAllowed.mockImplementationOnce(reclassify);
    await expect(listen('second')).rejects.toMatchObject({ status: 409 });
    const update = (workflowRevision: number) =>
      service.updateListener('owner', endpoint.id, listener.id, {
        workflowRevision,
        revision: listener.revision,
        mappings: { tag: '/new' },
      });
    await expect(update(revision)).rejects.toMatchObject({ status: 409 });
    expect(await repo.getListener('owner', endpoint.id, listener.id)).toEqual(
      previous,
    );
    expect((await repo.list('owner'))[0].listeners).toHaveLength(1);
    auth.assertAllowed.mockImplementationOnce(async () => {
      await db
        .getRepository(Automation)
        .increment({ id: workflow.id }, 'inputRevision', 1);
      return {};
    });
    await expect(update(revision + 1)).rejects.toMatchObject({ status: 409 });
    expect(await repo.getListener('owner', endpoint.id, listener.id)).toEqual(
      previous,
    );
    await expect(update(revision + 2)).resolves.toMatchObject({
      listeners: [{ revision: listener.revision + 1 }],
    });
  } finally {
    await db.destroy();
  }
});

it('refuses a listener on a device for a workflow for virtual machines', async () => {
  const { db, listen } = await fixture({
    inputs: [{ key: 'machine', type: 'virtual-machine', required: true }],
  });
  try {
    await expect(listen('first')).rejects.toThrow(
      'This workflow is for virtual machines and cannot run on a device.',
    );
  } finally {
    await db.destroy();
  }
});

it('does not start a webhook run of an AI workflow while AI is off', async () => {
  let aiEnabled = true;
  const { db, repo, service, endpoint, capability, listen, runner } =
    await fixture({
      steps: [{ id: 'agent', uses: 'ai.run', with: { prompt: 'Check' } }],
      features: {
        assertEnabled: (feature: string) => {
          if (feature === 'feature.ai' && !aiEnabled)
            throw new Error('AI is turned off.');
        },
      },
    });
  try {
    await listen('first');
    aiEnabled = false;
    await service.deliver(
      capability,
      JSON.stringify({ release: { tag: 'v1' } }),
    );
    const [delivery] = await repo.deliveries('owner', endpoint.id);
    expect(delivery.outcomes.map((item) => item.status)).toEqual([
      'unavailable',
    ]);
    expect(runner.dispatchCommittedRun).not.toHaveBeenCalled();
    await expect(listen('second')).rejects.toThrow('AI is turned off.');
  } finally {
    await db.destroy();
  }
});

it('refuses a new delivery with the restore conflict once admission closes, and still replays an accepted one', async () => {
  const admission = new InstanceAdmissionService();
  const { db, repo, service, endpoint, capability, listen, runner } =
    await fixture({ admission });
  try {
    await listen('first');
    const body = JSON.stringify({ release: { tag: 'v1' } });
    const accepted = await service.deliver(capability, body, 'one');
    expect(runner.dispatchCommittedRun).toHaveBeenCalledTimes(1);

    await admission.close();

    await expect(service.deliver(capability, body, 'two')).rejects.toEqual(
      expect.objectContaining({
        response: expect.objectContaining({ code: 'restore_in_progress' }),
      }),
    );
    await expect(service.deliver(capability, body, 'one')).resolves.toEqual(
      accepted,
    );
    expect(runner.dispatchCommittedRun).toHaveBeenCalledTimes(1);
    expect(await repo.deliveries('owner', endpoint.id)).toHaveLength(1);
  } finally {
    await db.destroy();
  }
});

it('never binds the machine of a workflow in a listener', async () => {
  const machine = { key: 'machine', type: 'android', required: true };
  const { db, service, workflow, endpoint, capability, runner } = await fixture(
    { inputs: [machine] },
  );
  const add = (bindings: object) =>
    service.addListener('owner', endpoint.id, {
      workflowRevision: workflow.inputRevision!,
      workflowId: workflow.id,
      targetDeviceId: 'first',
      startPolicy: 'require-running',
      mappings: {},
      ...bindings,
    });
  try {
    await expect(add({ mappings: { machine: '/device' } })).rejects.toThrow();
    await expect(add({ values: { machine: 'first' } })).rejects.toThrow();
    await add({});
    await service.deliver(capability, '');
    expect(runner.dispatchCommittedRun).toHaveBeenCalledTimes(1);
    expect(runner.dispatchCommittedRun.mock.calls[0][2]).toMatchObject({
      inputs: {},
      targetDeviceId: 'first',
    });
  } finally {
    await db.destroy();
  }
});

it('runs a listener of a workflow stored in format v2, whose text input is called machine', async () => {
  const { db, repo, workflow, service, endpoint, capability, runner } =
    await fixture({
      definitionJson: JSON.stringify({
        apiVersion: 'rebroid.io/automation/v2',
        kind: 'AndroidAutomation',
        metadata: { name: 'Release' },
        spec: {
          inputs: [{ key: 'machine', type: 'text', required: true }],
          steps: [
            { id: 'pause', uses: 'android.wait', with: { durationMs: 1 } },
          ],
        },
      }),
    });
  try {
    await service.addListener('owner', endpoint.id, {
      workflowRevision: workflow.inputRevision!,
      workflowId: workflow.id,
      targetDeviceId: 'device',
      startPolicy: 'require-running',
      mappings: { machine: '/till' },
    });
    await service.deliver(capability, '{"till":"front"}');
    const [{ outcomes }] = await repo.deliveries('owner', endpoint.id);
    expect(outcomes).toMatchObject([{ status: 'queued' }]);
    const [, runnable, options] = runner.dispatchCommittedRun.mock
      .calls[0] as unknown[] as [
      string,
      { definition: AutomationDefinition },
      { inputs: object },
    ];
    expect(options.inputs).toEqual({ machine: 'front' });
    expect(runnable.definition.spec.steps).toMatchObject([
      { uses: 'flow.wait' },
    ]);
  } finally {
    await db.destroy();
  }
});

it.each([
  { mappings: { machine: '/machine' } },
  { values: { machine: 'device' } },
  { secretChanges: { machine: 'device' } },
])('refuses the machine as an input of a listener: %j', async (source) => {
  const { db, workflow, service, endpoint } = await fixture({ inputs: [] });
  try {
    await expect(
      service.addListener('owner', endpoint.id, {
        workflowRevision: workflow.inputRevision!,
        workflowId: workflow.id,
        targetDeviceId: 'device',
        startPolicy: 'require-running',
        mappings: {},
        ...source,
      }),
    ).rejects.toThrow('"machine" is the machine of the run.');
  } finally {
    await db.destroy();
  }
});
