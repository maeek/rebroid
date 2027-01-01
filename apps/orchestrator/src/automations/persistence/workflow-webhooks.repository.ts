import { type UpdateWebhookSettings } from '@rebroid/core/contracts/workflow-webhooks';
import {
  BadRequestException,
  ConflictException,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import { DataSource, EntityManager } from 'typeorm';
import type { Automation } from '../entities/automation.entity';
import {
  AUTOMATION_WRITE_QUEUE,
  type AutomationWriteQueue,
} from './automation-write-queue';
import { webhookMethods } from '@rebroid/core/automation/webhook';
import {
  hashWebhookValue,
  workflowReviewConflict,
  listenerConfig,
  type StoredListener,
} from '../webhooks/workflow-webhook';
import { errorBody } from '../../common/errors/error-body';
import {
  allowedMethodsSchema,
  deliveryRetentionMs,
  isoTime,
  namesSchema,
  outcomesSchema,
  readListener,
  readStored,
  savedListenerConfigSchema,
  type DeliveryRecord,
  type DeliveryRow,
  type ListenerRow,
  type ListenerView,
  type ListenerViewRow,
  type ListenerWrite,
  type WebhookEndpointRow,
} from './workflow-webhook-records';
import {
  noMachineColumns,
  storedMachineOf,
  storedTargetColumns,
} from '@rebroid/core/automation/stored-target';
import { issueCapability, openCapability } from './workflow-webhook-capability';

function futureExpiry(value: string | null) {
  if (value === null) return null;
  const time = Date.parse(value);
  if (!Number.isFinite(time) || time <= Date.now())
    throw new BadRequestException('Choose a future webhook expiry.');
  return time;
}

@Injectable()
export class WorkflowWebhooksRepository {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    @Inject(AUTOMATION_WRITE_QUEUE)
    private readonly queue: AutomationWriteQueue,
  ) {}
  transaction<T>(fn: (manager: EntityManager) => Promise<T>) {
    return this.queue.run(() => this.db.transaction(fn));
  }

  private async owned(db: EntityManager, owner: string, id: string) {
    const rows: WebhookEndpointRow[] = await db.query(
      'SELECT id,name,ownerUserId,generation,enabled,allowedMethodsJson,expiresAt FROM workflow_webhooks WHERE id=? AND ownerUserId=?',
      [id, owner],
    );
    if (!rows[0]) throw new NotFoundException('Webhook not found.');
    return rows[0];
  }

  async authorize(db: EntityManager, digest: string, method: string) {
    const rows: WebhookEndpointRow[] = await db.query(
      'SELECT id,name,ownerUserId,generation,enabled,allowedMethodsJson,expiresAt FROM workflow_webhooks WHERE digest=? AND enabled=1 AND (expiresAt IS NULL OR expiresAt>?)',
      [digest, Date.now()],
    );
    const endpoint = rows[0];
    if (!endpoint) throw new NotFoundException('Webhook unavailable.');
    const allowedMethods = readStored(
      allowedMethodsSchema,
      endpoint.allowedMethodsJson,
      'allowed methods',
    );
    if (!allowedMethods.some((candidate) => candidate === method))
      throw new HttpException(
        errorBody(
          'webhook_method_not_allowed',
          'This webhook does not accept that HTTP method.',
          { allowedMethods },
        ),
        405,
      );
    return endpoint;
  }

  async listeners(
    db: EntityManager,
    endpointId: string,
  ): Promise<StoredListener[]> {
    const rows: ListenerRow[] = await db.query(
      'SELECT id,configJson,definitionHash,revision,inputSecretsJson,changedByAssistant,targetKind,targetHostId,targetDeviceId FROM workflow_webhook_listeners WHERE endpointId=? ORDER BY rowid',
      [endpointId],
    );
    return rows.map(readListener);
  }

  private async views(db: EntityManager, endpoints: WebhookEndpointRow[]) {
    if (!endpoints.length) return [];
    const listeners = new Map(
      endpoints.map(({ id }) => [id, [] as ListenerView[]]),
    );
    const rows = await db.query<ListenerViewRow[]>(
      `SELECT listener.id, endpointId, revision, configJson, definitionHash, listener.changedByAssistant, targetKind, targetHostId, targetDeviceId, workflow.definitionJson, workflow.name AS workflowName,
         (SELECT json_group_array(key) FROM json_each(listener.inputSecretsJson)) AS configuredKeysJson
       FROM workflow_webhook_listeners listener JOIN automations workflow ON workflow.id=listener.workflowId
       WHERE endpointId IN (SELECT value FROM json_each(?))
       ORDER BY endpointId, listener.rowid`,
      [JSON.stringify([...listeners.keys()])],
    );
    const affectedNames = new Map<string, Set<string>>();
    for (const row of rows) {
      const names = affectedNames.get(row.endpointId) ?? new Set<string>();
      names.add(row.workflowName);
      affectedNames.set(row.endpointId, names);
      const { targetDeviceId, ...config } = listenerConfig(
        readStored(
          savedListenerConfigSchema,
          row.configJson,
          'listener config',
        ),
      );
      const target = storedMachineOf(row);
      listeners.get(row.endpointId)!.push({
        ...config,
        ...(target && { targetDeviceId, target }),
        id: row.id,
        revision: row.revision,
        needsReview:
          row.definitionHash !== hashWebhookValue(row.definitionJson),
        ...(row.changedByAssistant && { changedByAssistant: true as const }),
        configuredSecrets: readStored(
          namesSchema,
          row.configuredKeysJson,
          'configured secrets',
        ),
      });
    }
    return endpoints.map(
      ({ id, name, enabled, allowedMethodsJson, expiresAt }) => ({
        id,
        name,
        enabled: Boolean(enabled),
        expiresAt: isoTime(expiresAt),
        allowedMethods: readStored(
          allowedMethodsSchema,
          allowedMethodsJson,
          'allowed methods',
        ),
        listeners: listeners.get(id)!,
        affectedWorkflows: [...(affectedNames.get(id) ?? [])],
      }),
    );
  }

  private async view(db: EntityManager, endpoint: WebhookEndpointRow) {
    const [view] = await this.views(db, [endpoint]);
    return view;
  }

  list(owner: string) {
    return this.transaction(async (db) => {
      const rows: WebhookEndpointRow[] = await db.query(
        'SELECT id,name,enabled,allowedMethodsJson,expiresAt FROM workflow_webhooks WHERE ownerUserId=? ORDER BY rowid',
        [owner],
      );
      return this.views(db, rows);
    });
  }

  async listSummaries(owner: string) {
    const rows = await this.db.query<
      Array<
        Pick<WebhookEndpointRow, 'id' | 'name' | 'enabled' | 'expiresAt'> & {
          workflowNamesJson: string;
          listenerCount: number;
          lastTriggeredAt: number | null;
        }
      >
    >(
      `SELECT w.id, w.name, w.enabled, w.expiresAt, w.lastTriggeredAt,
         (SELECT COUNT(*) FROM workflow_webhook_listeners l WHERE l.endpointId=w.id) AS listenerCount,
         (SELECT json_group_array(DISTINCT a.name) FROM workflow_webhook_listeners l JOIN automations a ON a.id=l.workflowId WHERE l.endpointId=w.id) AS workflowNamesJson
       FROM workflow_webhooks w WHERE w.ownerUserId=? ORDER BY w.rowid`,
      [owner],
    );
    return rows.map(
      ({
        enabled,
        expiresAt,
        lastTriggeredAt,
        workflowNamesJson,
        ...endpoint
      }) => ({
        ...endpoint,
        enabled: Boolean(enabled),
        expiresAt: isoTime(expiresAt),
        lastTriggeredAt: isoTime(lastTriggeredAt),
        affectedWorkflows: readStored(
          namesSchema,
          workflowNamesJson,
          'workflow names',
        ),
      }),
    );
  }

  get(owner: string, id: string) {
    return this.transaction(async (db) =>
      this.view(db, await this.owned(db, owner, id)),
    );
  }

  create(owner: string, name: string, settings: UpdateWebhookSettings = {}) {
    return this.transaction(async (db) => {
      const [{ count }]: { count: number }[] = await db.query(
        'SELECT count(*) AS count FROM workflow_webhooks WHERE ownerUserId=?',
        [owner],
      );
      if (count >= 100)
        throw new ConflictException('Webhook endpoint limit reached.');
      const id = randomUUID();
      const { capability, digest, sealedCapability } = await issueCapability(
        db,
        owner,
        id,
      );
      const allowedMethods = webhookMethods.filter((method) =>
        (settings.allowedMethods ?? ['POST']).includes(method),
      );
      const expiresAt = futureExpiry(settings.expiresAt ?? null);
      await db.query(
        'INSERT INTO workflow_webhooks(id,ownerUserId,name,digest,sealedCapability,allowedMethodsJson,expiresAt) VALUES(?,?,?,?,?,?,?)',
        [
          id,
          owner,
          name,
          digest,
          sealedCapability,
          JSON.stringify(allowedMethods),
          expiresAt,
        ],
      );
      return {
        endpoint: {
          id,
          name,
          enabled: true,
          allowedMethods,
          expiresAt: isoTime(expiresAt),
          listeners: [],
        },
        capability,
      };
    });
  }

  rotate(owner: string, id: string) {
    return this.transaction(async (db) => {
      const row = await this.owned(db, owner, id);
      const { capability, digest, sealedCapability } = await issueCapability(
        db,
        owner,
        id,
      );
      await db.query(
        'UPDATE workflow_webhooks SET digest=?,sealedCapability=?,generation=generation+1 WHERE id=? AND ownerUserId=?',
        [digest, sealedCapability, id, owner],
      );
      return { endpoint: await this.view(db, row), capability };
    });
  }

  async copyUrl(owner: string, id: string) {
    const [row] = await this.db.query<
      Array<{ digest: string; sealedCapability: string }>
    >(
      'SELECT digest,sealedCapability FROM workflow_webhooks WHERE id=? AND ownerUserId=?',
      [id, owner],
    );
    if (!row) throw new NotFoundException('Webhook not found.');
    return {
      capability: await openCapability(
        this.db.manager,
        owner,
        id,
        row.digest,
        row.sealedCapability,
      ),
    };
  }

  rename(owner: string, id: string, name: string) {
    return this.transaction(async (db) => {
      const row = await this.owned(db, owner, id);
      await db.query(
        'UPDATE workflow_webhooks SET name=? WHERE id=? AND ownerUserId=?',
        [name, id, owner],
      );
      return this.view(db, { ...row, name });
    });
  }

  updateSettings(owner: string, id: string, settings: UpdateWebhookSettings) {
    return this.transaction(async (db) => {
      const row = await this.owned(db, owner, id);
      const methods = settings.allowedMethods;
      const allowedMethodsJson = methods
        ? JSON.stringify(
            webhookMethods.filter((method) => methods.includes(method)),
          )
        : row.allowedMethodsJson;
      const expiresAt =
        settings.expiresAt === undefined
          ? row.expiresAt
          : futureExpiry(settings.expiresAt);
      if (
        row.allowedMethodsJson !== allowedMethodsJson ||
        row.expiresAt !== expiresAt
      )
        await db.query(
          'UPDATE workflow_webhooks SET allowedMethodsJson=?,expiresAt=?,generation=generation+1 WHERE id=? AND ownerUserId=?',
          [allowedMethodsJson, expiresAt, id, owner],
        );
      return this.view(db, { ...row, allowedMethodsJson, expiresAt });
    });
  }

  setEnabled(owner: string, id: string, enabled: boolean) {
    return this.transaction(async (db) => {
      const row = await this.owned(db, owner, id);
      if (Boolean(row.enabled) !== enabled)
        await db.query(
          'UPDATE workflow_webhooks SET enabled=?,generation=generation+1 WHERE id=?',
          [Number(enabled), id],
        );
      return this.view(db, { ...row, enabled: Number(enabled) });
    });
  }

  remove(owner: string, id: string) {
    return this.transaction(async (db) => {
      await this.owned(db, owner, id);
      await db.query('DELETE FROM workflow_webhooks WHERE id=?', [id]);
      return { id };
    });
  }

  private async assertWorkflowRevision(
    db: EntityManager,
    owner: string,
    workflowId: string,
    revision: number,
  ) {
    const [current] = await db.query<Array<{ id: string }>>(
      'SELECT id FROM automations WHERE ownerUserId=? AND id=? AND inputRevision=?',
      [owner, workflowId, revision],
    );
    if (!current) throw workflowReviewConflict();
  }

  addListener(
    owner: string,
    id: string,
    {
      listenerId,
      config,
      target,
      definitionHash,
      inputSecretsJson,
      workflowRevision,
      changedByAssistant,
    }: ListenerWrite,
  ) {
    return this.transaction(async (db) => {
      const row = await this.owned(db, owner, id);
      await this.assertWorkflowRevision(
        db,
        owner,
        config.workflowId,
        workflowRevision,
      );
      const [{ count }]: { count: number }[] = await db.query(
        'SELECT count(*) AS count FROM workflow_webhook_listeners WHERE endpointId=?',
        [id],
      );
      if (count >= 16)
        throw new ConflictException('Webhook listener limit reached.');
      const { targetKind, targetHostId, targetDeviceId } = target
        ? storedTargetColumns(target)
        : noMachineColumns(config.workflowId);
      await db.query(
        'INSERT INTO workflow_webhook_listeners(id,endpointId,workflowId,targetKind,targetHostId,targetDeviceId,definitionHash,configJson,inputSecretsJson,changedByAssistant) VALUES(?,?,?,?,?,?,?,?,?,?)',
        [
          listenerId,
          id,
          config.workflowId,
          targetKind,
          targetHostId,
          targetDeviceId,
          definitionHash,
          JSON.stringify(config),
          inputSecretsJson,
          Number(changedByAssistant),
        ],
      );
      return this.view(db, row);
    });
  }

  async getListener(owner: string, id: string, listenerId: string) {
    const [row] = await this.db.query<ListenerRow[]>(
      `SELECT l.id, l.configJson, l.definitionHash, l.revision, l.inputSecretsJson, l.changedByAssistant,
         l.targetKind, l.targetHostId, l.targetDeviceId
       FROM workflow_webhook_listeners l JOIN workflow_webhooks w ON w.id=l.endpointId
       WHERE w.ownerUserId=? AND w.id=? AND l.id=?`,
      [owner, id, listenerId],
    );
    if (!row) throw new NotFoundException('Listener unavailable.');
    return readListener(row);
  }

  updateListener(
    owner: string,
    id: string,
    {
      listenerId,
      revision,
      config,
      target,
      definitionHash,
      inputSecretsJson,
      workflowRevision,
      changedByAssistant,
    }: ListenerWrite & { revision: number },
  ) {
    return this.transaction(async (db) => {
      const endpoint = await this.owned(db, owner, id);
      await this.assertWorkflowRevision(
        db,
        owner,
        config.workflowId,
        workflowRevision,
      );
      const { targetKind, targetHostId, targetDeviceId } = target
        ? storedTargetColumns(target)
        : noMachineColumns(config.workflowId);
      const updated: unknown[] = await db.query(
        'UPDATE workflow_webhook_listeners SET revision=revision+1,targetKind=?,targetHostId=?,targetDeviceId=?,configJson=?,definitionHash=?,inputSecretsJson=?,changedByAssistant=? WHERE id=? AND endpointId=? AND revision=? RETURNING id',
        [
          targetKind,
          targetHostId,
          targetDeviceId,
          JSON.stringify(config),
          definitionHash,
          inputSecretsJson,
          Number(changedByAssistant),
          listenerId,
          id,
          revision,
        ],
      );
      if (!updated.length)
        throw new ConflictException('Listener changed. Reload before saving.');
      return this.view(db, endpoint);
    });
  }

  removeListener(owner: string, id: string, listenerId: string) {
    return this.transaction(async (db) => {
      const row = await this.owned(db, owner, id);
      await db.query(
        'DELETE FROM workflow_webhook_listeners WHERE endpointId=? AND id=?',
        [id, listenerId],
      );
      return this.view(db, row);
    });
  }

  async listenerBindings(db: EntityManager, endpoint: WebhookEndpointRow) {
    const rows = await db.query<
      Array<
        Pick<ListenerRow, 'id' | 'revision'> &
          Pick<Automation, 'definitionJson' | 'inputRevision'>
      >
    >(
      `SELECT l.id, l.revision, a.definitionJson, a.inputRevision
       FROM workflow_webhook_listeners l
       JOIN automations a ON a.id=l.workflowId AND a.ownerUserId=?
       WHERE l.endpointId=?`,
      [endpoint.ownerUserId, endpoint.id],
    );
    return new Map(rows.map((row) => [row.id, row]));
  }

  async assertCurrent(
    endpoint: WebhookEndpointRow,
    listener: StoredListener,
    workflow: Automation,
  ) {
    const [grant] = await this.db.query<{ workflowCurrent: number }[]>(
      `SELECT a.definitionJson=? AND a.inputRevision=? AS workflowCurrent
       FROM workflow_webhooks w
       JOIN workflow_webhook_listeners l ON l.endpointId=w.id
       JOIN automations a ON a.id=l.workflowId AND a.ownerUserId=w.ownerUserId
       WHERE w.ownerUserId=? AND w.id=? AND w.enabled=1 AND w.generation=?
         AND l.id=? AND l.revision=? AND a.id=? AND (w.expiresAt IS NULL OR w.expiresAt>?)`,
      [
        workflow.definitionJson,
        workflow.inputRevision,
        endpoint.ownerUserId,
        endpoint.id,
        endpoint.generation,
        listener.id,
        listener.revision,
        workflow.id,
        Date.now(),
      ],
    );
    if (!grant) throw new ConflictException('Webhook authorization changed.');
    if (!grant.workflowCurrent)
      throw new ConflictException('The workflow binding changed.');
  }

  async replay(
    db: EntityManager,
    id: string,
    key: string | null,
    fingerprint: string | null,
  ) {
    if (!key) return;
    const rows: DeliveryRow[] = await db.query(
      'SELECT id,fingerprint FROM workflow_webhook_deliveries WHERE endpointId=? AND requestKey=? AND createdAt>=?',
      [id, key, Date.now() - deliveryRetentionMs],
    );
    if (!rows[0]) return;
    if (rows[0].fingerprint !== fingerprint)
      throw new ConflictException(
        'The idempotency key was already used with a different payload.',
      );
    return rows[0].id;
  }

  async checkBudget(db: EntityManager, owner: string) {
    const [{ count }]: { count: number }[] = await db.query(
      'SELECT count(*) AS count FROM workflow_webhook_deliveries WHERE ownerUserId=? AND createdAt>=?',
      [owner, Date.now() - 60_000],
    );
    if (count >= 60)
      throw new HttpException('Webhook delivery limit reached.', 429);
  }

  async record(
    db: EntityManager,
    {
      id,
      endpointId,
      owner,
      requestId,
      key,
      fingerprint,
      outcomes,
    }: DeliveryRecord,
  ) {
    const createdAt = Date.now();
    await db.query(
      'DELETE FROM workflow_webhook_deliveries WHERE createdAt<?',
      [createdAt - deliveryRetentionMs],
    );
    await db.query(
      'INSERT INTO workflow_webhook_deliveries(id,endpointId,ownerUserId,requestId,createdAt,requestKey,fingerprint,outcomesJson) VALUES(?,?,?,?,?,?,?,?)',
      [
        id,
        endpointId,
        owner,
        requestId,
        createdAt,
        key,
        fingerprint,
        JSON.stringify(outcomes),
      ],
    );
    const updated = await db.query<{ id: string }[]>(
      'UPDATE workflow_webhooks SET lastTriggeredAt=? WHERE id=? AND ownerUserId=? AND (expiresAt IS NULL OR expiresAt>?) RETURNING id',
      [createdAt, endpointId, owner, Date.now()],
    );
    if (!updated.length) throw new NotFoundException('Webhook unavailable.');
  }

  async workflowDeliveries(owner: string, workflowId: string) {
    const rows = await this.db.query<
      Array<DeliveryRow & { endpointId: string; endpointName: string }>
    >(
      `SELECT d.id,d.createdAt,d.outcomesJson,d.endpointId,e.name AS endpointName
       FROM workflow_webhook_deliveries d JOIN workflow_webhooks e ON e.id=d.endpointId AND e.ownerUserId=d.ownerUserId
       WHERE d.ownerUserId=? AND d.createdAt>=? AND EXISTS (
         SELECT 1 FROM json_each(d.outcomesJson) x WHERE json_extract(x.value,'$.workflowId')=?
       ) ORDER BY d.createdAt DESC,d.rowid DESC LIMIT 50`,
      [owner, Date.now() - deliveryRetentionMs, workflowId],
    );
    return rows.map(
      ({ id, createdAt, endpointId, endpointName, outcomesJson }) => ({
        id,
        createdAt: new Date(createdAt).toISOString(),
        endpointId,
        endpointName,
        outcomes: readStored(outcomesSchema, outcomesJson, 'outcomes').filter(
          (outcome) => outcome.workflowId === workflowId,
        ),
      }),
    );
  }

  deliveries(owner: string, id: string) {
    return this.transaction(async (db) => {
      await this.owned(db, owner, id);
      const rows: DeliveryRow[] = await db.query(
        'SELECT id,createdAt,outcomesJson FROM workflow_webhook_deliveries WHERE endpointId=? AND createdAt>=? ORDER BY createdAt DESC,rowid DESC LIMIT 50',
        [id, Date.now() - deliveryRetentionMs],
      );
      return rows.map((row) => ({
        id: row.id,
        createdAt: new Date(row.createdAt).toISOString(),
        outcomes: readStored(outcomesSchema, row.outcomesJson, 'outcomes'),
      }));
    });
  }
}
