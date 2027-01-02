import {
  type UpdateWebhookListener,
  type CreateWebhookListener,
  type WebhookOutcome,
} from '@rebroid/core/contracts/workflow-webhooks';
import { readStoredAutomationDefinition } from '../definition/stored-automation-definition';
import {
  BadRequestException,
  ConflictException,
  HttpException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  requestSources,
  type RequestSource,
} from '@rebroid/core/access/headers';
import { randomUUID } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import { toAutomationRunStartPolicy } from '../runner/automation-runner-policy';
import {
  runFailures,
  runFailureOf,
} from '@rebroid/core/automation/run-failures';
import {
  machineTypeOf,
  valueInputs,
} from '@rebroid/core/automation/workflow-inputs';
import {
  FeatureDisabledException,
  FeatureFlagsService,
} from '../../feature-flags/feature-flags.service';
import {
  WORKFLOW_TARGETS,
  type WorkflowTarget,
  type WorkflowTargetsPort,
} from '../../workflow-targets/contracts/workflow-targets.port';
import {
  refuseMachineKeys,
  WorkflowInputsError,
  patchWorkflowSecrets,
  readBoundWorkflowSecrets,
  textInputOverrides,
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
  AutomationRunAdmissionService,
  type AdmittedRun,
} from '../runner/automation-run-admission.service';
import { AutomationAuthorizationError } from '../runner/automation-run-authorization.service';
import { getErrorMessage } from '../../common/error-message';
import {
  INSTANCE_ADMISSION,
  type InstanceAdmissionPort,
} from '../../instance-admission/contracts/instance-admission.port';
import type { AutomationRunTargetOptions } from '../runner/automation-runner-options';
import { AutomationRunnerService } from '../runner/automation-runner.service';
import { machineBusyError } from '../runner/machine-busy-error';
import { markAfterSave } from '../services/assistant-mark';
import {
  machineRunOptions,
  withWorkflowMark,
} from '../runner/automation-target-request';
import {
  hashWebhookValue,
  workflowReviewConflict,
  listenerConfig,
  listenerMachine,
  mapDeliveryInputs,
  requestFingerprint,
  type ListenerDraft,
  type StoredListener,
} from './workflow-webhook';
import { isRequestRejection } from '../../common/errors/request-rejected.error';

interface Candidate {
  outcome: WebhookOutcome;
  /** The run to store. Without its machine it only does the steps at the end of the workflow. */
  admitted?: AdmittedRun;
  /** The run to store in its place when it is refused its machine after all. */
  refused?: (refusal: unknown) => AdmittedRun | undefined;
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
  admitted: AdmittedRun;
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

/** What a listener keeps in place of a machine. Its run holds the workflow itself. */
const withoutMachine = (workflowId: string) => ({
  target: null,
  targetDeviceId: workflowId,
  startPolicy: 'require-running' as const,
});

/** The machine of a listener, as the options of a run. */
const listenerRunOptions = ({
  target,
  profileMode,
  profileName,
  startPolicy,
}: Pick<
  ListenerDraft,
  'target' | 'profileMode' | 'profileName' | 'startPolicy'
>): AutomationRunTargetOptions => {
  if (!target) return {};
  if (target.kind !== 'device') return machineRunOptions(target);
  return {
    targetDeviceId: target.id,
    targetProfileMode: profileMode,
    targetProfileName: profileName,
    currentProfileOnly: !profileMode && !profileName,
    startPolicy: toAutomationRunStartPolicy(startPolicy),
  };
};

@Injectable()
export class WorkflowWebhooksService {
  private readonly logger = new Logger(WorkflowWebhooksService.name);
  private readonly pendingByOwner = new Map<string, number>();
  constructor(
    private readonly repo: WorkflowWebhooksRepository,
    private readonly workflows: AutomationsRepository,
    private readonly features: FeatureFlagsService,
    private readonly writer: AutomationRunEventsRepository,
    private readonly events: AutomationRunEventBus,
    private readonly starts: AutomationRunAdmissionService,
    private readonly runner: AutomationRunnerService,
    private readonly config: ConfigService,
    @Inject(INSTANCE_ADMISSION)
    private readonly admission: InstanceAdmissionPort,
    @Inject(WORKFLOW_TARGETS)
    private readonly kinds: WorkflowTargetsPort,
  ) {}

  private async validateBindings(
    owner: string,
    listenerId: string,
    { workflowRevision, secretChanges, target, ...config }: ListenerDraft,
    existingSecrets = '{}',
  ) {
    this.features.assertEnabled('feature.workflows');
    const workflow = await this.workflows.findByOwnerAndId(
      owner,
      config.workflowId,
    );
    if (!workflow) throw new NotFoundException('Workflow unavailable.');
    if (workflow.inputRevision !== workflowRevision)
      throw workflowReviewConflict();
    const definition = readStoredAutomationDefinition(workflow.definitionJson);
    if (!target && machineTypeOf(definition) !== null)
      throw new BadRequestException('Choose a machine.');
    refuseMachineKeys(definition, config.mappings);
    refuseMachineKeys(definition, config.values);
    await this.starts.assertListener(
      owner,
      definition,
      withWorkflowMark(listenerRunOptions({ ...config, target }), workflow),
    );
    const declared = new Set(
      valueInputs(definition.spec.inputs).map(({ key }) => key),
    );
    // Whoever sends a delivery fills in texts. An object is picked here, by the person who approves the listener.
    if (Object.keys(config.mappings).some((key) => !declared.has(key)))
      throw new BadRequestException(
        'Bindings must match declared workflow input types.',
      );
    textInputOverrides(config.values ?? {}, definition);
    const binding = {
      id: workflow.id + ':listener:' + listenerId,
      ownerUserId: owner,
      inputSecretsJson: existingSecrets,
    };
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
      target,
      definitionHash: hashWebhookValue(workflow.definitionJson),
      inputSecretsJson,
    };
  }

  async addListener(
    owner: string,
    id: string,
    input: CreateWebhookListener,
    askedBy: RequestSource = requestSources.token,
  ) {
    const { workflowRevision, workflowId, mappings, values, secretChanges } =
      input;
    const machine = listenerMachine(input) ?? withoutMachine(workflowId);
    const listenerId = randomUUID();
    const saved = await this.validateBindings(owner, listenerId, {
      workflowRevision,
      workflowId,
      ...machine,
      mappings,
      values,
      secretChanges,
    });
    return this.repo.addListener(owner, id, {
      listenerId,
      ...saved,
      workflowRevision,
      changedByAssistants: markAfterSave(askedBy),
    });
  }

  async updateListener(
    owner: string,
    id: string,
    listenerId: string,
    patch: UpdateWebhookListener,
    askedBy: RequestSource = requestSources.token,
  ) {
    const previous = await this.repo.getListener(owner, id, listenerId);
    if (previous.revision !== patch.revision)
      throw new ConflictException('Listener changed. Reload before saving.');
    const { revision, workflowRevision, secretChanges } = patch;
    const prior = listenerConfig(previous);
    const saved = await this.validateBindings(
      owner,
      listenerId,
      {
        ...prior,
        target: previous.target,
        ...listenerMachine(patch),
        mappings: patch.mappings ?? prior.mappings,
        values: patch.values ?? prior.values,
        secretChanges,
        workflowRevision,
      },
      previous.inputSecretsJson,
    );
    return this.repo.updateListener(owner, id, {
      listenerId,
      revision,
      ...saved,
      workflowRevision,
      changedByAssistants: markAfterSave(askedBy, previous.changedByAssistants),
    });
  }

  /** The reason the owner may read about a listener that could not run. Undefined for anything unexpected. */
  private refusalReason(kind: WorkflowTarget['kind'], error: unknown) {
    if (error instanceof AutomationAuthorizationError) {
      if (error.code !== 'authorization_rejected') return undefined;
      return runFailureOf(error.message)
        ? error.message
        : runFailures.accountNotAllowed;
    }
    if (error instanceof FeatureDisabledException) {
      const { feature } = error.getResponse() as { feature?: string };
      const provider = this.kinds.providerOf(kind);
      return feature === provider.feature
        ? provider.featureOffMessage
        : undefined;
    }
    const message = getErrorMessage(error);
    return runFailureOf(message) ? message : undefined;
  }

  private async prepare(
    owner: string,
    listener: StoredListener,
    payload: unknown,
  ): Promise<Candidate> {
    const identity = {
      listenerId: listener.id,
      ...(listener.target && { targetDeviceId: listener.targetDeviceId }),
      workflowId: listener.workflowId,
      ...(listener.target &&
        listener.target.kind !== 'device' && { target: listener.target }),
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
    const options = (): AutomationRunTargetOptions => ({
      ...listenerRunOptions(listener),
      automationTriggerId: listener.id,
      ...(listener.changedByAssistants && {
        assistant: listener.changedByAssistants,
      }),
      inputs: this.deliveredInputs(workflow, listener, payload),
      inputsWithoutDefault: new Set(Object.keys(listener.mappings)),
    });
    const refused = (refusal: unknown) => {
      // What is turned off starts nothing, as with a schedule.
      if (refusal instanceof FeatureDisabledException) return undefined;
      try {
        return this.starts.admitRefused(
          workflow,
          AutomationRunTrigger.Webhook,
          options(),
          refusal,
        );
      } catch {
        // The machine was not the reason then, and the delivery says what was.
        return undefined;
      }
    };
    try {
      return {
        outcome: { ...identity, status: 'queued' },
        admitted: await this.starts.admit(
          workflow,
          AutomationRunTrigger.Webhook,
          options(),
        ),
        refused,
      };
    } catch (error) {
      if (error instanceof WorkflowInputsError)
        return { outcome: { ...identity, status: 'invalid_inputs' } };
      // Refusals are expected; anything else is a bug.
      if (
        !(error instanceof HttpException) &&
        !(error instanceof AutomationAuthorizationError)
      ) {
        this.logger.error(
          `Could not admit webhook listener ${listener.id}: ${getErrorMessage(error)}`,
          error instanceof Error ? error.stack : undefined,
        );
      }
      const reason = this.refusalReason(listener.target?.kind ?? 'none', error);
      return {
        outcome: {
          ...identity,
          status: 'unavailable',
          ...(reason && { reason }),
        },
        admitted: refused(error),
      };
    }
  }

  /** The values that the listener keeps, and those it takes from the payload. */
  private deliveredInputs(
    workflow: Automation,
    listener: StoredListener,
    payload: unknown,
  ) {
    return {
      ...listener.values,
      ...readBoundWorkflowSecrets(
        {
          id: workflow.id + ':listener:' + listener.id,
          ownerUserId: workflow.ownerUserId,
          inputSecretsJson: listener.inputSecretsJson,
        },
        readStoredAutomationDefinition(workflow.definitionJson),
      ),
      ...mapDeliveryInputs(listener.mappings, payload),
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
      candidate: { outcome, admitted, refused },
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
    if (!admitted) return undefined;
    const { entity: workflow } = admitted.runnable;
    if (
      binding.definitionJson !== workflow.definitionJson ||
      binding.inputRevision !== workflow.inputRevision
    ) {
      outcome.status = 'workflow_changed';
      return undefined;
    }
    const store = async (toStore: AdmittedRun): Promise<CommittedRun> => {
      const { run, events } = await this.writer.enqueueInTransaction(db, {
        ...toStore.record,
        webhookEndpointId: endpoint.id,
        webhookDeliveryId: deliveryId,
      });
      outcome.runId = run.id;
      const options = {
        ...toStore.options,
        assertWebhookGrant: async () => {
          this.features.assertEnabled('feature.workflows');
          await this.repo.assertCurrent(endpoint, listener, workflow);
        },
      };
      return { id: run.id, admitted: { ...toStore, options }, events };
    };
    try {
      return await store(admitted);
    } catch (error) {
      if (error instanceof AutomationRunTargetConflictError) {
        outcome.status = 'target_busy';
        const ending = refused?.(machineBusyError(this.kinds, admitted));
        return ending ? await store(ending) : undefined;
      }
      if (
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
    for (const { id, admitted, events } of dispatch) {
      for (const event of events) this.events.publish(event);
      this.runner.dispatch(id, admitted);
    }
  }
}
