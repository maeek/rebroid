import { readStoredAutomationDefinition } from '../definition/stored-automation-definition';
import {
  assertUnattendedWorkflow,
  workflowUsesAi,
} from './automation-runner-policy';
import { resolveWorkflowInputs } from '../definition/workflow-inputs';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
  OnModuleDestroy,
  Optional,
} from '@nestjs/common';
import { setTimeout as delay } from 'node:timers/promises';
import { Automation } from '../entities/automation.entity';
import {
  AutomationRunStatus,
  AutomationRunTrigger,
  type AutomationRun,
} from '../entities/automation-run.entity';
import { AutomationRunEventBus } from '../events/automation-run-event-bus.service';
import {
  AutomationRunTargetConflictError,
  ShortcutInvocationConflictError,
} from '../persistence/automation-run-events.repository';
import { AutomationRunsRepository } from '../persistence/automation-runs.repository';
import { AutomationRunExecutionService } from './automation-run-execution.service';
import type {
  AdmitAutomationTargetWork,
  AutomationRunTargetOptions,
} from './automation-runner-options';
import { AutomationRunStartPolicy } from './automation-runner-options';
import { EphemeralAutomationRegistryService } from './ephemeral-automation-registry.service';
import { adHocStepAutomationIdPrefix } from '../contracts/automation-run-kind';
import { RunnableAutomation } from './automation-runnable';
import {
  AutomationDefinition,
  visitAutomationSteps,
} from '@rebroid/core/automation/definition';
import { hasActionInputBinding } from '@rebroid/core/automation/command-registry';
import { workflowInputReference } from '../definition/workflow-inputs';
import { AutomationCommandRegistryService } from '../commands/automation-command-registry.service';
import { AutomationsRepository } from '../persistence/automations.repository';
import { MetricsService } from '../../metrics/metrics.service';
import { AutomationEgressRoutesService } from '../egress/automation-egress-routes.service';
import { getErrorMessage } from '../../common/error-message';
import {
  ANDROID_APPS_AUTOMATION,
  type AndroidAppsAutomationPort,
} from '../../android-apps/contracts/android-apps-automation.port';
import { externalDefinitionIssue } from '@rebroid/core/automation/device-capabilities';
import {
  INSTANCE_ADMISSION,
  type InstanceAdmissionPort,
} from '../../instance-admission/contracts/instance-admission.port';

const terminalStatuses = new Set<AutomationRunStatus>([
  AutomationRunStatus.Success,
  AutomationRunStatus.Failed,
  AutomationRunStatus.Canceled,
]);
const cancellationWriteRetryDelaysMs = [50, 250];
const cancellationRecoveryInitialDelayMs = 1_000;
const cancellationRecoveryMaxDelayMs = 30_000;

type ActiveRun = {
  abortController: AbortController;
  pendingTargetWork: Set<Promise<unknown>>;
};

@Injectable()
export class AutomationRunnerService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(AutomationRunnerService.name);
  private readonly activeRuns = new Map<string, ActiveRun>();
  private readonly pendingCancellations = new Map<
    string,
    Promise<AutomationRun | null>
  >();
  private readonly shutdown = new AbortController();

  constructor(
    private readonly runs: AutomationRunsRepository,
    private readonly events: AutomationRunEventBus,
    private readonly ephemeralAutomations: EphemeralAutomationRegistryService,
    private readonly execution: AutomationRunExecutionService,
    private readonly metrics: MetricsService,
    private readonly features: FeatureFlagsService,
    private readonly commands: AutomationCommandRegistryService,
    private readonly workflows: AutomationsRepository,
    @Inject(INSTANCE_ADMISSION)
    private readonly admission: InstanceAdmissionPort,
    private readonly egressRoutes: AutomationEgressRoutesService,
    @Optional()
    @Inject(ANDROID_APPS_AUTOMATION)
    private readonly devices?: AndroidAppsAutomationPort,
  ) {}

  async onApplicationBootstrap() {
    const message = 'Automation stopped because the orchestrator restarted.';
    for (const run of await this.runs.listAllActive()) {
      // Routes go back before the interrupted run releases its device.
      await this.egressRoutes.restoreRun(run.id);
      await this.events.transitionRun(run.id, {
        status: AutomationRunStatus.Failed,
        completedAt: new Date(),
        error: message,
      });
    }
    // Runs that ended while a restore failed, for example before a crash.
    await this.egressRoutes.restorePending().catch((error: unknown) => {
      this.logger.warn(
        `Could not restore pending egress routes: ${getErrorMessage(error)}`,
      );
    });
  }

  onModuleDestroy() {
    this.shutdown.abort();
  }

  validateBoundFields(
    definition: AutomationDefinition,
    inputs: Record<string, string>,
  ) {
    visitAutomationSteps(definition.spec.steps, (step) => {
      if (!('uses' in step)) return;
      const fields = Object.entries(step.with);
      if (!fields.some(([, value]) => workflowInputReference(value))) return;
      const resolved: Record<string, unknown> = {};
      const deferred: string[] = [];
      for (const [field, value] of fields) {
        const input = workflowInputReference(value);
        if (hasActionInputBinding(value)) deferred.push(field);
        else if (!input) resolved[field] = value;
        else if (Object.hasOwn(inputs, input)) resolved[field] = inputs[input];
      }
      try {
        this.commands.normalizeInput(step.uses, resolved, deferred);
      } catch {
        throw new BadRequestException(
          `The inputs for workflow step "${step.id}" are invalid.`,
        );
      }
    });
  }

  enqueue(
    automation: Automation,
    trigger: AutomationRunTrigger,
    options: AutomationRunTargetOptions = {},
  ) {
    this.features.assertEnabled('feature.workflows');
    const definition =
      options.draftDefinition ??
      readStoredAutomationDefinition(automation.definitionJson);
    // Gate the run before it reserves or starts a device, not when it reaches the AI step.
    if (workflowUsesAi(definition)) this.features.assertEnabled('feature.ai');
    if (trigger !== AutomationRunTrigger.Manual)
      assertUnattendedWorkflow(definition);
    if (definition.spec.inputs?.length || options.inputs !== undefined) {
      const inputs = resolveWorkflowInputs(
        automation,
        definition,
        options.inputs,
      );
      this.validateBoundFields(definition, inputs);
      const usesSavedSecret = definition.spec.inputs?.some(
        (i) =>
          i.type === 'secret' &&
          !Object.hasOwn(options.inputs ?? {}, i.key) &&
          Object.hasOwn(inputs, i.key),
      );
      const assertTriggerBindings = options.assertInputBindings;
      options = {
        ...options,
        inputs,
        ...(usesSavedSecret && {
          assertInputBindings: async () => {
            await assertTriggerBindings?.();
            const current = await this.workflows.findByOwnerAndId(
              automation.ownerUserId,
              automation.id,
            );
            if (!current || current.inputRevision !== automation.inputRevision)
              throw new ConflictException(
                'Saved workflow inputs have changed. Start a new run.',
              );
          },
        }),
      };
    }
    return this.admission.admit('workflow_run', () =>
      this.enqueueRunnable(
        {
          definition,
          entity: automation,
          ephemeral: false,
        },
        trigger,
        options,
      ),
    );
  }

  enqueueEphemeral(
    ownerUserId: string,
    definition: AutomationDefinition,
    trigger: AutomationRunTrigger,
    options: AutomationRunTargetOptions = {},
    userMessage?: { prompt: string; clientMessageId?: string },
  ) {
    this.features.assertEnabled('feature.ai');
    return this.admission.admit('workflow_run', () =>
      this.enqueueRunnable(
        this.ephemeralAutomations.create(ownerUserId, definition),
        trigger,
        options,
        userMessage,
      ),
    );
  }

  /** One step tried from a device's Workflows tab: a run without a stored workflow or run history entry. */
  enqueueStepTrial(
    ownerUserId: string,
    definition: AutomationDefinition,
    options: AutomationRunTargetOptions,
  ) {
    this.features.assertEnabled('feature.workflows');
    if (workflowUsesAi(definition))
      throw new BadRequestException(
        'Try AI steps from the device agent instead.',
      );
    return this.admission.admit('workflow_run', () =>
      this.enqueueRunnable(
        this.ephemeralAutomations.create(
          ownerUserId,
          definition,
          adHocStepAutomationIdPrefix,
        ),
        AutomationRunTrigger.Manual,
        options,
      ),
    );
  }

  private async enqueueRunnable(
    runnable: RunnableAutomation,
    trigger: AutomationRunTrigger,
    options: AutomationRunTargetOptions,
    userMessage?: { prompt: string; clientMessageId?: string },
  ) {
    const targetDeviceId = options.targetDeviceId;
    if (!targetDeviceId) {
      if (runnable.ephemeral)
        this.ephemeralAutomations.delete(runnable.entity.id);
      throw new ConflictException(
        'A target device is required to run an automation.',
      );
    }

    let run;
    try {
      // Every target is an Android device for now.
      this.features.assertEnabled('feature.android');
      const device = await this.devices?.getAutomationDevice?.(targetDeviceId);
      const isExternal = device?.kind === 'external';
      if (isExternal) {
        this.features.assertEnabled('feature.external-devices');
        if (device.ownerUserId !== runnable.entity.ownerUserId)
          throw new NotFoundException('Target device was not found.');
        const issue = externalDefinitionIssue(runnable.definition);
        if (issue) throw new BadRequestException(issue);
        if (
          options.targetProfileName ||
          options.targetProfileMode ||
          options.startPolicy === AutomationRunStartPolicy.StartIfNeeded
        ) {
          throw new BadRequestException(
            'External devices require a verified connection and do not accept startup or profile options.',
          );
        }
      }
      run = await this.events.enqueueRun(
        {
          automationId: runnable.entity.id,
          ...options.shortcutInvocation,
          automationTriggerId: options.automationTriggerId ?? null,
          ownerUserId: runnable.entity.ownerUserId,
          targetDeviceId,
          ...(isExternal && { targetKind: 'external' as const }),
          ...(isExternal &&
            options.targetAttachmentId && {
              targetAttachmentId: options.targetAttachmentId,
            }),
          targetProfileMode: options.targetProfileMode ?? null,
          targetProfileName: options.targetProfileName ?? null,
          trigger,
          ...(options.draftDefinition && { draft: true }),
        },
        userMessage,
        ...(options.apiGrant ? ([options.apiGrant] as const) : []),
      );
    } catch (error) {
      // The invocation and target reservation commit together. Only the writer dispatches.
      if (
        options.shortcutInvocation &&
        (error instanceof ShortcutInvocationConflictError ||
          error instanceof AutomationRunTargetConflictError)
      ) {
        const prior = await this.runs.findShortcutInvocation(
          runnable.entity.ownerUserId,
          options.shortcutInvocation.invocationKey,
        );
        if (prior) {
          if (
            prior.shortcutId !== options.shortcutInvocation.shortcutId ||
            prior.shortcutRevision !==
              options.shortcutInvocation.shortcutRevision ||
            prior.automationId !== runnable.entity.id ||
            prior.targetDeviceId !== targetDeviceId ||
            (prior.targetAttachmentId ?? null) !==
              (options.targetAttachmentId ?? null)
          ) {
            throw new ConflictException(
              'This invocation belongs to a different shortcut, revision or attachment.',
            );
          }
          return prior;
        }
      }
      if (runnable.ephemeral) {
        this.ephemeralAutomations.delete(runnable.entity.id);
      }
      if (error instanceof AutomationRunTargetConflictError) {
        throw new ConflictException(
          `An automation run is already active for target device "${targetDeviceId}".`,
        );
      }
      throw error;
    }

    this.dispatchCommittedRun(run.id, runnable, options);
    return run;
  }

  async cancel(ownerUserId: string, runId: string) {
    const run = await this.runs.findMetadataByOwnerAndId(ownerUserId, runId);
    if (!run) {
      throw new NotFoundException(`Automation run "${runId}" was not found.`);
    }
    if (terminalStatuses.has(run.status)) return run;

    const canceled = await (this.pendingCancellations.get(runId) ??
      this.beginCancellation(runId));
    return (
      canceled ??
      (await this.runs.findMetadataByOwnerAndId(ownerUserId, runId)) ??
      run
    );
  }

  private beginCancellation(runId: string) {
    // A queued run can be canceled while enqueue is still publishing its event.
    const alreadyTracked = this.activeRuns.has(runId);
    const active = this.getOrCreateActiveRun(runId);
    const cancellation = Promise.resolve().then(async () => {
      active.abortController.abort();
      // Keep the run's reservation while admitted Android operations settle.
      await Promise.allSettled(active.pendingTargetWork);
      await this.egressRoutes.restoreRun(runId);
      return this.persistCancellation(runId);
    });
    this.pendingCancellations.set(runId, cancellation);
    void cancellation
      .catch((error: unknown) => this.recoverCancellation(runId, error))
      .finally(() => {
        this.pendingCancellations.delete(runId);
        if (!alreadyTracked && this.activeRuns.get(runId) === active) {
          this.activeRuns.delete(runId);
        }
      });
    return cancellation;
  }

  private async persistCancellation(runId: string) {
    const { signal } = this.shutdown;
    for (const [index, delayMs] of cancellationWriteRetryDelaysMs.entries()) {
      signal.throwIfAborted();
      try {
        return await this.writeCancellation(runId);
      } catch (error) {
        this.logCancellationWriteFailure(runId, index + 1, error);
        await delay(delayMs, undefined, { signal });
      }
    }
    signal.throwIfAborted();
    return this.writeCancellation(runId);
  }

  private async recoverCancellation(runId: string, error: unknown) {
    const { signal } = this.shutdown;
    if (signal.aborted) return;
    this.logger.warn(
      `Retrying cancellation write for automation run ${runId}: ${getErrorMessage(error)}`,
    );
    let delayMs = cancellationRecoveryInitialDelayMs;
    let attempt = cancellationWriteRetryDelaysMs.length + 1;
    while (!signal.aborted) {
      try {
        await delay(delayMs, undefined, { signal, ref: false });
        signal.throwIfAborted();
        attempt += 1;
        await this.writeCancellation(runId);
        return;
      } catch (writeError) {
        if (!signal.aborted)
          this.logCancellationWriteFailure(runId, attempt, writeError);
        delayMs = Math.min(delayMs * 2, cancellationRecoveryMaxDelayMs);
      }
    }
  }

  private logCancellationWriteFailure(
    runId: string,
    attempt: number,
    error: unknown,
  ) {
    this.logger.warn(
      `Cancellation write attempt ${attempt} for automation run ${runId} failed: ${getErrorMessage(error)}`,
    );
  }

  private async writeCancellation(runId: string) {
    const canceled = await this.events.transitionRun(runId, {
      status: AutomationRunStatus.Canceled,
      completedAt: new Date(),
      error: 'Canceled by user.',
    });
    if (canceled) {
      this.metrics.automationRunFinished(
        canceled.trigger,
        canceled.status,
        canceled.startedAt,
      );
    }
    return canceled;
  }

  dispatchCommittedRun(
    runId: string,
    runnable: RunnableAutomation,
    targetOptions: AutomationRunTargetOptions,
  ) {
    const active = this.getOrCreateActiveRun(runId);
    const abortSignal = active.abortController.signal;
    const admitTargetWork: AdmitAutomationTargetWork = async (operation) => {
      const pending = Promise.resolve().then(() => {
        abortSignal.throwIfAborted();
        return operation();
      });
      active.pendingTargetWork.add(pending);
      try {
        return await pending;
      } finally {
        active.pendingTargetWork.delete(pending);
      }
    };
    const execution = this.execution
      .execute({
        runId,
        automationId: runnable.entity.id,
        ...((targetOptions.apiGrant ||
          targetOptions.draftDefinition ||
          targetOptions.inputs ||
          targetOptions.shortcutInvocation ||
          targetOptions.assertWebhookGrant) && { capturedWorkflow: runnable }),
        targetOptions,
        abortSignal,
        admitTargetWork,
      })
      .catch((error: unknown) => {
        this.logger.error(
          `Automation execution dispatch failed for ${runId}: ${error instanceof Error ? error.message : String(error)}`,
        );
      })
      .finally(() => this.activeRuns.delete(runId));
    // Dispatch happens inside the admitted enqueue, so a restore waits for the whole run.
    this.admission.track(
      'workflow_run',
      `workflow run ${runId} (${runnable.entity.name})`,
      execution,
    );
  }

  private getOrCreateActiveRun(runId: string) {
    const current = this.activeRuns.get(runId);
    if (current) return current;

    const active: ActiveRun = {
      abortController: new AbortController(),
      pendingTargetWork: new Set(),
    };
    this.activeRuns.set(runId, active);
    return active;
  }
}
