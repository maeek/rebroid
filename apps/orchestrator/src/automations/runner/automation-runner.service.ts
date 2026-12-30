import { deviceHostId } from '@rebroid/core/automation/stored-target';
import { workflowUsesAi } from './automation-runner-policy';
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
import { EphemeralAutomationRegistryService } from './ephemeral-automation-registry.service';
import { adHocStepAutomationIdPrefix } from '@rebroid/core/contracts/automation-runs';
import { RunnableAutomation } from './automation-runnable';
import type { AutomationDefinition } from '@rebroid/core/automation/definition';
import { deviceBusy } from '@rebroid/core/automation/run-failures';
import { MetricsService } from '../../metrics/metrics.service';
import { AutomationEgressRoutesService } from '../egress/automation-egress-routes.service';
import { getErrorMessage } from '../../common/error-message';
import { errorBody } from '../../common/errors/error-body';
import {
  WORKFLOW_TARGETS,
  type WorkflowTargetsPort,
} from '../../workflow-targets/contracts/workflow-targets.port';
import {
  AutomationRunAdmissionService,
  type AdmittedRun,
} from './automation-run-admission.service';
import { workflowTargetOf } from './automation-target-request';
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
    private readonly starts: AutomationRunAdmissionService,
    @Inject(INSTANCE_ADMISSION)
    private readonly admission: InstanceAdmissionPort,
    private readonly egressRoutes: AutomationEgressRoutesService,
    @Inject(WORKFLOW_TARGETS)
    private readonly targets: WorkflowTargetsPort,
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

  enqueue(
    automation: Automation,
    trigger: AutomationRunTrigger,
    options?: AutomationRunTargetOptions,
  ) {
    return this.admission.admit('workflow_run', async () =>
      this.store(await this.starts.admit(automation, trigger, options)),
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
    return this.enqueueUnsaved(
      () => this.ephemeralAutomations.create(ownerUserId, definition),
      trigger,
      options,
      userMessage,
    );
  }

  /** Steps without a stored workflow, so their run gets no entry in the run history. */
  enqueueSteps(
    ownerUserId: string,
    definition: AutomationDefinition,
    options: AutomationRunTargetOptions,
  ) {
    this.features.assertEnabled('feature.workflows');
    if (workflowUsesAi(definition))
      throw new BadRequestException(
        'Try AI steps from the device agent instead.',
      );
    return this.enqueueUnsaved(
      () =>
        this.ephemeralAutomations.create(
          ownerUserId,
          definition,
          adHocStepAutomationIdPrefix,
        ),
      options.apiGrant ? AutomationRunTrigger.Api : AutomationRunTrigger.Manual,
      options,
    );
  }

  private enqueueUnsaved(
    create: () => RunnableAutomation,
    trigger: AutomationRunTrigger,
    options: AutomationRunTargetOptions,
    userMessage?: { prompt: string; clientMessageId?: string },
  ) {
    return this.admission.admit('workflow_run', async () => {
      const runnable = create();
      try {
        return await this.store(
          await this.starts.admitRunnable(runnable, trigger, options),
          userMessage,
        );
      } catch (error) {
        this.ephemeralAutomations.delete(runnable.entity.id);
        throw error;
      }
    });
  }

  /** Stores an admitted run, which reserves its machine, and starts it. */
  private async store(
    admitted: AdmittedRun,
    userMessage?: { prompt: string; clientMessageId?: string },
  ) {
    const { options, record } = admitted;
    let run;
    try {
      run = await this.events.enqueueRun(
        record,
        userMessage,
        ...(options.apiGrant ? ([options.apiGrant] as const) : []),
      );
    } catch (error) {
      // The invocation and target reservation commit together. Only the writer dispatches.
      if (
        error instanceof ShortcutInvocationConflictError ||
        error instanceof AutomationRunTargetConflictError
      ) {
        const prior = await this.priorInvocation(admitted);
        if (prior) return prior;
      }
      if (error instanceof AutomationRunTargetConflictError)
        throw this.busyError(admitted);
      throw error;
    }
    this.dispatch(run.id, admitted);
    return run;
  }

  /** The run that the same invocation of a shortcut started before. */
  private async priorInvocation({ options, record }: AdmittedRun) {
    const { shortcutInvocation } = options;
    if (!shortcutInvocation) return null;
    const prior = await this.runs.findShortcutInvocation(
      record.ownerUserId,
      shortcutInvocation.invocationKey,
    );
    if (!prior) return null;
    // A run on a container stores the id that its name had, which the shortcut does not know.
    const isOnDevice =
      workflowTargetOf(record.targetDeviceId, options).kind === 'device';
    if (
      prior.shortcutId !== shortcutInvocation.shortcutId ||
      prior.shortcutRevision !== shortcutInvocation.shortcutRevision ||
      prior.automationId !== record.automationId ||
      prior.targetDeviceId !== record.targetDeviceId ||
      (prior.targetHostId ?? deviceHostId) !==
        (options.targetHostId ?? deviceHostId) ||
      (isOnDevice &&
        (prior.targetAttachmentId ?? null) !==
          (options.targetAttachmentId ?? null))
    ) {
      throw new ConflictException(
        'This invocation belongs to a different shortcut, revision, machine or attachment.',
      );
    }
    return prior;
  }

  private busyError({ options, record: { targetDeviceId } }: AdmittedRun) {
    const { busyMessage } = this.targets.providerOf(
      workflowTargetOf(targetDeviceId, options).kind,
    );
    return new ConflictException(
      busyMessage
        ? errorBody('workflow_machine_busy', busyMessage, { statusCode: 409 })
        : deviceBusy(targetDeviceId),
    );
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
      // Keep the run's reservation while admitted operations settle.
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

  /** Starts a run that is stored. Whoever stored it in a transaction of its own calls this after the commit. */
  dispatch(
    runId: string,
    {
      runnable,
      options: targetOptions,
    }: Pick<AdmittedRun, 'runnable' | 'options'>,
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
