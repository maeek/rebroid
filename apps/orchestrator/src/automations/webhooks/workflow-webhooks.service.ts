import { readStoredAutomationDefinition } from '../definition/stored-automation-definition';
import {
  BadRequestException,
  ConflictException,
  HttpException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import type { AutomationDefinition } from '@rebroid/core/automation/definition';
import {
  assertUnattendedWorkflow,
  workflowUsesAi,
} from '../runner/automation-runner-policy';
import { externalDefinitionIssue } from '@rebroid/core/automation/device-capabilities';
import { valueInputs } from '@rebroid/core/automation/workflow-inputs';
import type { AndroidAutomationApplication } from '../../android-apps/contracts/android-apps-automation.port';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import {
  refuseMachineKeys,
  resolveWorkflowInputs,
  patchWorkflowSecrets,
  readBoundWorkflowSecrets,
} from '../definition/workflow-inputs';
import type { Automation } from '../entities/automation.entity';
import { AutomationRunTrigger } from '../entities/automation-run.entity';
import { AutomationRunEventBus } from '../events/automation-run-event-bus.service';
import {
  AutomationRunEventsRepository,
  AutomationRunTargetConflictError,
} from '../persistence/automation-run-events.repository';
import { AutomationsRepository } from '../persistence/automations.repository';
import { WorkflowWebhooksRepository } from '../persistence/workflow-webhooks.repository';
import type { WebhookEndpointRow } from '../persistence/workflow-webhook-records';
import {
  AutomationAuthorizationError,
  AutomationRunAuthorizationService,
} from '../runner/automation-run-authorization.service';
import { getErrorMessage } from '../../common/error-message';
import {
  INSTANCE_ADMISSION,
  type InstanceAdmissionPort,
} from '../../instance-admission/contracts/instance-admission.port';
import {
  AutomationRunStartPolicy,
  type AutomationRunTargetOptions,
} from '../runner/automation-runner-options';
import { AutomationRunnerService } from '../runner/automation-runner.service';
import { AutomationTargetApplicationService } from '../services/automation-target-application.service';
import {
  hashWebhookValue,
  workflowReviewConflict,
  listenerConfig,
  mapDeliveryInputs,
  requestFingerprint,
  type ListenerConfig,
  type StoredListener,
  type ListenerPatch,
  type NewListener,
  type WebhookOutcome,
} from './workflow-webhook';
import { isRequestRejection } from '../../common/errors/request-rejected.error';

interface Admission {
  workflow: Automation;
  definition: AutomationDefinition;
  options: AutomationRunTargetOptions;
}
interface Candidate {
  outcome: WebhookOutcome;
  admission?: Admission;
}
interface WebhookDelivery {
  endpoint: WebhookEndpointRow;
  listeners: StoredListener[];
  digest: string;
  key: string | null;
  fingerprint: string | null;
  payload: unknown;
  requestId: string;
  method: string;
}
interface CommittedRun {
  id: string;
  admission: Admission;
  events: Awaited<
    ReturnType<AutomationRunEventsRepository['enqueueInTransaction']>
  >['events'];
}
type ListenerBinding =
  Awaited<
    ReturnType<WorkflowWebhooksRepository['listenerBindings']>
  > extends Map<string, infer Binding>
    ? Binding
    : never;

/** An offline remembered device connects when the run starts; it is authorized as a connection. */
const webhookOperation = (
  target: AndroidAutomationApplication,
  listener: ListenerConfig,
) => {
  if (target.kind === 'external')
    return target.attachmentId ? 'attach' : 'connect';
  return listener.startPolicy === 'start-if-needed' ? 'start' : 'attach';
};

@Injectable()
export class WorkflowWebhooksService {
  private readonly logger = new Logger(WorkflowWebhooksService.name);
  private readonly pendingByOwner = new Map<string, number>();
  constructor(
    private readonly repo: WorkflowWebhooksRepository,
    private readonly workflows: AutomationsRepository,
    private readonly targets: AutomationTargetApplicationService,
    private readonly auth: AutomationRunAuthorizationService,
    private readonly features: FeatureFlagsService,
    private readonly writer: AutomationRunEventsRepository,
    private readonly events: AutomationRunEventBus,
    private readonly runner: AutomationRunnerService,
    private readonly config: ConfigService,
    @Inject(INSTANCE_ADMISSION)
    private readonly admission: InstanceAdmissionPort,
  ) {}

  private async validateBindings(
    owner: string,
    listenerId: string,
    { workflowRevision, ...input }: NewListener,
    existingSecrets = '{}',
  ) {
    this.features.assertEnabled('feature.workflows');
    const workflow = await this.workflows.findByOwnerAndId(
      owner,
      input.workflowId,
    );
    if (!workflow) throw new NotFoundException('Workflow unavailable.');
    if (workflow.inputRevision !== workflowRevision)
      throw workflowReviewConflict();
    const definition = readStoredAutomationDefinition(workflow.definitionJson);
    refuseMachineKeys(definition, input.mappings);
    refuseMachineKeys(definition, input.values);
    await this.authorize(owner, definition, input);
    const declared = new Map(
      valueInputs(definition.spec.inputs).map(({ key, type }) => [key, type]),
    );
    if (
      Object.keys(input.mappings).some((key) => !declared.has(key)) ||
      Object.keys(input.values ?? {}).some(
        (key) => declared.get(key) !== 'text',
      )
    )
      throw new BadRequestException(
        'Bindings must match declared workflow input types.',
      );
    const binding = {
      id: workflow.id + ':listener:' + listenerId,
      ownerUserId: owner,
      inputSecretsJson: existingSecrets,
    };
    const { secretChanges, ...config } = input;
    const inputSecretsJson = patchWorkflowSecrets(
      binding,
      definition,
      secretChanges,
    );
    const sources = [
      ...Object.keys(config.mappings),
      ...Object.keys(config.values ?? {}),
      ...Object.keys(JSON.parse(inputSecretsJson) as object),
    ];
    if (new Set(sources).size !== sources.length)
      throw new BadRequestException('Choose one source per workflow input.');
    return {
      config,
      definitionHash: hashWebhookValue(workflow.definitionJson),
      inputSecretsJson,
    };
  }

  async addListener(owner: string, id: string, input: NewListener) {
    const listenerId = randomUUID();
    const { config, definitionHash, inputSecretsJson } =
      await this.validateBindings(owner, listenerId, input);
    return this.repo.addListener(owner, id, {
      listenerId,
      config,
      definitionHash,
      inputSecretsJson,
      workflowRevision: input.workflowRevision,
    });
  }

  async updateListener(
    owner: string,
    id: string,
    listenerId: string,
    patch: ListenerPatch,
  ) {
    const previous = await this.repo.getListener(owner, id, listenerId);
    if (previous.revision !== patch.revision)
      throw new ConflictException('Listener changed. Reload before saving.');
    const priorConfig = listenerConfig(previous);
    const oldSecrets = previous.inputSecretsJson;
    const { revision, ...changes } = patch;
    const { config, definitionHash, inputSecretsJson } =
      await this.validateBindings(
        owner,
        listenerId,
        { ...priorConfig, ...changes },
        oldSecrets,
      );
    return this.repo.updateListener(owner, id, {
      listenerId,
      revision,
      config,
      definitionHash,
      inputSecretsJson,
      workflowRevision: patch.workflowRevision,
    });
  }

  private async authorize(
    owner: string,
    definition: AutomationDefinition,
    listener: ListenerConfig,
  ) {
    assertUnattendedWorkflow(definition);
    if (workflowUsesAi(definition)) this.features.assertEnabled('feature.ai');
    this.runner.assertRunsOn('device', definition);
    const target = await this.targets.assertOwnerAccess(
      owner,
      listener.targetDeviceId,
    );
    if (target.kind === 'external') {
      this.features.assertEnabled('feature.external-devices');
      if (
        (!target.attachmentId && !target.unattendedConnect) ||
        listener.startPolicy === 'start-if-needed' ||
        listener.profileMode ||
        listener.profileName ||
        externalDefinitionIssue(definition)
      )
        throw new ConflictException(
          'External device is unavailable for this workflow.',
        );
    }
    await this.auth.assertAllowed(owner, definition, listener.targetDeviceId, {
      webhook: true,
      operation: webhookOperation(target, listener),
      ...(target.kind === 'external' &&
        target.attachmentId && { attachmentId: target.attachmentId }),
      profileMode: listener.profileMode,
      profileName: listener.profileName,
    });
    return target;
  }

  private async prepare(
    owner: string,
    listener: StoredListener,
    payload: unknown,
  ): Promise<Candidate> {
    const identity = {
      listenerId: listener.id,
      targetDeviceId: listener.targetDeviceId,
      workflowId: listener.workflowId,
    };
    const workflow = await this.workflows.findByOwnerAndId(
      owner,
      listener.workflowId,
    );
    if (
      !workflow ||
      hashWebhookValue(workflow.definitionJson) !== listener.definitionHash
    )
      return { outcome: { ...identity, status: 'workflow_changed' } };
    const definition = readStoredAutomationDefinition(workflow.definitionJson);
    let target: Awaited<ReturnType<WorkflowWebhooksService['authorize']>>;
    try {
      target = await this.authorize(owner, definition, listener);
    } catch (error) {
      // Authorization and availability refusals are expected; anything else is a bug.
      if (
        !(error instanceof HttpException) &&
        !(error instanceof AutomationAuthorizationError)
      ) {
        this.logger.error(
          `Could not authorize webhook listener ${listener.id}: ${getErrorMessage(error)}`,
          error instanceof Error ? error.stack : undefined,
        );
      }
      return { outcome: { ...identity, status: 'unavailable' } };
    }
    let inputs: Record<string, string>;
    try {
      inputs = resolveWorkflowInputs(
        workflow,
        definition,
        {
          ...listener.values,
          ...readBoundWorkflowSecrets(
            {
              id: workflow.id + ':listener:' + listener.id,
              ownerUserId: owner,
              inputSecretsJson: listener.inputSecretsJson,
            },
            definition,
          ),
          ...mapDeliveryInputs(listener.mappings, payload),
        },
        new Set(Object.keys(listener.mappings)),
      );
      this.runner.validateBoundFields(definition, inputs);
    } catch (error) {
      if (error instanceof ServiceUnavailableException)
        return { outcome: { ...identity, status: 'unavailable' } };
      if (!(error instanceof BadRequestException)) throw error;
      return { outcome: { ...identity, status: 'invalid_inputs' } };
    }
    const options: AutomationRunTargetOptions = {
      inputs,
      targetDeviceId: listener.targetDeviceId,
      targetKind: target.kind ?? 'managed',
      targetAttachmentId:
        target.kind === 'external' ? target.attachmentId : undefined,
      targetProfileMode: listener.profileMode,
      targetProfileName: listener.profileName,
      currentProfileOnly: !listener.profileMode && !listener.profileName,
      startPolicy:
        listener.startPolicy === 'start-if-needed'
          ? AutomationRunStartPolicy.StartIfNeeded
          : AutomationRunStartPolicy.RequireRunning,
    };
    return {
      outcome: { ...identity, status: 'queued' },
      admission: { workflow, definition, options },
    };
  }

  async deliver(
    capability: string,
    raw: string,
    idempotencyKey?: string,
    requestId: string = randomUUID(),
    method = 'POST',
  ) {
    this.features.assertEnabled('feature.workflows');
    const digest = hashWebhookValue(capability);
    const key = idempotencyKey ? hashWebhookValue(idempotencyKey) : null;
    const fingerprint = key
      ? requestFingerprint(
          this.config.getOrThrow<string>('app.sharedSecret'),
          raw,
          method,
        )
      : null;
    const snapshot = await this.repo.transaction(async (db) => {
      const endpoint = await this.repo.authorize(db, digest, method);
      const prior = await this.repo.replay(db, endpoint.id, key, fingerprint);
      if (prior) return { prior } as const;
      await this.repo.checkBudget(db, endpoint.ownerUserId);
      return {
        endpoint,
        listeners: await this.repo.listeners(db, endpoint.id),
      } as const;
    });
    if (snapshot.prior) return { deliveryId: snapshot.prior };
    if (!snapshot.endpoint) throw new NotFoundException('Webhook unavailable.');
    let payload: unknown;
    if (raw.length)
      try {
        payload = JSON.parse(raw) as unknown;
      } catch {
        throw new BadRequestException('Expected a JSON body.');
      }
    const { endpoint, listeners } = snapshot;
    const pending = this.pendingByOwner.get(endpoint.ownerUserId) ?? 0;
    if (pending >= 4)
      throw new HttpException('Webhook delivery limit reached.', 429);
    this.pendingByOwner.set(endpoint.ownerUserId, pending + 1);
    try {
      // A replayed delivery returns above; a new one queues runs, which a restore refuses.
      return await this.admission.admit('workflow_run', () =>
        this.admitDelivery({
          endpoint,
          listeners,
          digest,
          key,
          fingerprint,
          payload,
          requestId,
          method,
        }),
      );
    } finally {
      const remaining = this.pendingByOwner.get(endpoint.ownerUserId)! - 1;
      if (remaining) this.pendingByOwner.set(endpoint.ownerUserId, remaining);
      else this.pendingByOwner.delete(endpoint.ownerUserId);
    }
  }

  /**
   * Prepares every listener outside the database transaction, then admits the delivery against
   * the endpoint generation, replay record and budget committed inside it. Runs dispatch only
   * after the transaction commits, in listener order.
   */
  private async admitDelivery(delivery: WebhookDelivery) {
    const { endpoint, listeners, payload } = delivery;
    const candidates = await Promise.all(
      listeners.map((listener) =>
        this.prepare(endpoint.ownerUserId, listener, payload),
      ),
    );
    const committed = await this.repo.transaction((db) =>
      this.commitDelivery(db, delivery, candidates),
    );
    this.dispatchCommittedRuns(committed.dispatch);
    return { deliveryId: committed.deliveryId };
  }

  private async commitDelivery(
    db: EntityManager,
    {
      endpoint,
      listeners,
      digest,
      key,
      fingerprint,
      requestId,
      method,
    }: WebhookDelivery,
    candidates: Candidate[],
  ) {
    this.features.assertEnabled('feature.workflows');
    const current = await this.repo.authorize(db, digest, method);
    if (current.generation !== endpoint.generation)
      throw new ConflictException('Webhook configuration changed.');
    const prior = await this.repo.replay(db, current.id, key, fingerprint);
    const dispatch: CommittedRun[] = [];
    if (prior) return { deliveryId: prior, dispatch };
    await this.repo.checkBudget(db, current.ownerUserId);
    const deliveryId = randomUUID();
    const active = await this.repo.listenerBindings(db, current);
    for (const [index, candidate] of candidates.entries()) {
      const queued = await this.enqueueCandidate(db, {
        endpoint: current,
        deliveryId,
        listener: listeners[index],
        binding: active.get(candidate.outcome.listenerId),
        candidate,
      });
      if (queued) dispatch.push(queued);
    }
    await this.repo.record(db, {
      id: deliveryId,
      endpointId: current.id,
      owner: current.ownerUserId,
      requestId,
      key,
      fingerprint,
      outcomes: candidates.map((item) => item.outcome),
    });
    return { deliveryId, dispatch };
  }

  /**
   * Queues one prepared listener inside the delivery transaction. A listener or workflow that
   * changed since preparation, or a busy target, records its outcome instead of a run.
   */
  private async enqueueCandidate(
    db: EntityManager,
    {
      endpoint,
      deliveryId,
      listener,
      binding,
      candidate: { outcome, admission },
    }: {
      endpoint: WebhookEndpointRow;
      deliveryId: string;
      listener: StoredListener;
      binding: ListenerBinding | undefined;
      candidate: Candidate;
    },
  ): Promise<CommittedRun | undefined> {
    if (!binding || binding.revision !== listener.revision) {
      outcome.status = 'unavailable';
      return undefined;
    }
    if (!admission) return undefined;
    const { workflow, options } = admission;
    if (
      binding.definitionJson !== workflow.definitionJson ||
      binding.inputRevision !== workflow.inputRevision
    ) {
      outcome.status = 'workflow_changed';
      return undefined;
    }
    try {
      const { run, events } = await this.writer.enqueueInTransaction(db, {
        ownerUserId: endpoint.ownerUserId,
        automationId: workflow.id,
        automationTriggerId: outcome.listenerId,
        webhookEndpointId: endpoint.id,
        webhookDeliveryId: deliveryId,
        targetDeviceId: options.targetDeviceId!,
        targetKind: options.targetKind,
        targetAttachmentId: options.targetAttachmentId,
        targetProfileMode: options.targetProfileMode ?? null,
        targetProfileName: options.targetProfileName ?? null,
        trigger: AutomationRunTrigger.Webhook,
      });
      outcome.runId = run.id;
      options.assertWebhookGrant = async () => {
        this.features.assertEnabled('feature.workflows');
        await this.repo.assertCurrent(endpoint, listener, workflow);
      };
      return { id: run.id, admission, events };
    } catch (error) {
      if (error instanceof AutomationRunTargetConflictError)
        outcome.status = 'target_busy';
      else if (
        error instanceof ConflictException ||
        error instanceof NotFoundException ||
        isRequestRejection(error, 'conflict')
      )
        outcome.status = 'unavailable';
      else throw error;
      return undefined;
    }
  }

  /** Publishes each committed run's queued events, then hands the run to the runner. */
  private dispatchCommittedRuns(dispatch: CommittedRun[]) {
    for (const { id, admission, events } of dispatch) {
      for (const event of events) this.events.publish(event);
      this.runner.dispatchCommittedRun(
        id,
        {
          entity: admission.workflow,
          definition: admission.definition,
          ephemeral: false,
        },
        admission.options,
      );
    }
  }
}
