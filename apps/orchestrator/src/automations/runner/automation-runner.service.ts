import {
  deviceHostId,
  noMachineColumns,
} from '@rebroid/core/automation/stored-target';
import { machineTypeOf } from '@rebroid/core/automation/workflow-inputs';
import { randomUUID } from 'node:crypto';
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
  type QueuedRun,
} from '../persistence/automation-run-events.repository';
import { AutomationRunsRepository } from '../persistence/automation-runs.repository';
import { AutomationRunExecutionService } from './automation-run-execution.service';
import type { AutomationRunTargetOptions } from './automation-runner-options';
import { EphemeralAutomationRegistryService } from './ephemeral-automation-registry.service';
import { adHocStepAutomationIdPrefix } from '@rebroid/core/contracts/automation-runs';
import { RunnableAutomation } from './automation-runnable';
import type { AutomationDefinition } from '@rebroid/core/automation/definition';
import { MetricsService } from '../../metrics/metrics.service';
import { AutomationEgressRoutesService } from '../egress/automation-egress-routes.service';
import { getErrorMessage } from '../../common/error-message';
import {
  WORKFLOW_TARGETS,
  type WorkflowTargetsPort,
} from '../../workflow-targets/contracts/workflow-targets.port';
import {
  AutomationRunAdmissionService,
  type AdmittedRun,
} from './automation-run-admission.service';
import { AutomationRunEnd } from './automation-run-end';
import { MachineBusyError, machineBusyError } from './machine-busy-error';
import { TargetWork } from './target-work';
import { workflowTargetOf, type RunGrants } from './automation-target-request';
import { automationPublicFailure } from './automation-public-failure';
import {
  MachineClaimedError,
  MachineClaims,
} from '../management/machine-claims';
import { usedByStarter } from '../management/run-management';
import {
  holdsMachineOf,
  lineageOf,
  maxRunDepth,
  type BlockRun,
  type ChildRunRequest,
  type ChildRunResult,
  type ParentRun,
  type StartChildRun,
} from './child-runs';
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

/** A child run may do what its parent may. In the clean-up of a run, a webhook that is gone no longer stops it. */
const inheritedGrants = (
  { apiGrant, assistant, assertWebhookGrant }: RunGrants,
  atEnd: boolean,
): RunGrants => ({
  // Without the key of the request, which answers for the first run only.
  ...(apiGrant && { apiGrant: { apiTokenId: apiGrant.apiTokenId } }),
  ...(assistant && { assistant }),
  ...(assertWebhookGrant && {
    assertWebhookGrant: atEnd ? async () => undefined : assertWebhookGrant,
  }),
});

type ActiveRun = {
  abortController: AbortController;
  targetWork: TargetWork;
  end: AutomationRunEnd;
  parentRunId?: string;
  /** Undefined while the run is only stored. */
  execution?: Promise<void>;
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
    private readonly claims: MachineClaims,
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

  /**
   * Stores a run that could not start and does its steps at the end, so that it can tell of that. Whoever asked and
   * waits for the answer is told at once instead. Undefined for a workflow without such steps.
   */
  enqueueRefused(
    automation: Automation,
    trigger: AutomationRunTrigger,
    options: AutomationRunTargetOptions,
    refusal: unknown,
  ) {
    return this.admission.admit('workflow_run', async () => {
      const admitted = this.starts.admitRefused(
        automation,
        trigger,
        options,
        refusal,
      );
      return admitted && this.store(admitted);
    });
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
    let run;
    try {
      run = await this.reserve(admitted, {}, userMessage);
    } catch (error) {
      // The invocation and target reservation commit together. Only the writer dispatches.
      if (
        error instanceof ShortcutInvocationConflictError ||
        error instanceof MachineBusyError
      ) {
        const prior = await this.priorInvocation(admitted);
        if (prior) return prior;
      }
      throw error;
    }
    void this.dispatch(run.id, admitted);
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

  /**
   * Starts a run for a step of another run, which waits for it. It gets the
   * rights of that run and every check of a run of its own. Never throws: what
   * keeps it from starting is a result too.
   */
  private readonly startChild: StartChildRun = async (parent, request) => {
    try {
      const { runId, execution } = await this.enqueueChild(parent, request);
      return await this.followChild(
        parent.run.ownerUserId,
        runId,
        execution,
        request.signal,
      );
    } catch (error) {
      const { message, redacted } = automationPublicFailure(error);
      if (redacted)
        this.logger.warn(
          `Step ${request.stepId} of automation run ${parent.run.id} could not start a run: ${getErrorMessage(error)}`,
        );
      return {
        runId: null,
        status: error instanceof MachineBusyError ? 'busy' : 'failed',
        error: message,
      };
    }
  };

  private enqueueChild(parent: ParentRun, request: ChildRunRequest) {
    const { stepId, workflow, block, atEnd, signal } = request;
    const { run } = parent;
    const runId = randomUUID();
    const lineage = lineageOf(parent);
    if (lineage.length >= maxRunDepth)
      throw new ConflictException(
        `Workflows can only start each other ${maxRunDepth} levels deep.`,
      );
    if (holdsMachineOf(lineage, request.options))
      throw new ConflictException(usedByStarter);
    const options: AutomationRunTargetOptions = {
      ...inheritedGrants(parent.options, atEnd),
      // Several runs at once may each start the same workflow, so a child run without a machine holds itself.
      ...(machineTypeOf(workflow.definition) === null && {
        ...noMachineColumns(runId),
        targetKind: 'none',
      }),
      ...request.options,
      ...(block &&
        parent.options.draftDefinition && {
          draftDefinition: workflow.definition,
        }),
    };
    return this.admission.admit('workflow_run', async () => {
      signal.throwIfAborted();
      const admitted = await this.starts.admitChild(
        workflow,
        run.trigger,
        options,
        { isBlock: block !== undefined },
      );
      await this.reserve(
        admitted,
        {
          id: runId,
          parentRunId: run.id,
          parentStepId: stepId,
          ...(run.webhookEndpointId && {
            webhookEndpointId: run.webhookEndpointId,
          }),
        },
        undefined,
        lineage.at(-1)!.run.id,
      );
      return {
        runId,
        execution: this.dispatch(runId, admitted, { parent, block }),
      };
    });
  }

  /** Waits for a child run, which the signal cancels. It always gets to clean up before this returns. */
  private async followChild(
    ownerUserId: string,
    runId: string,
    execution: Promise<void>,
    signal: AbortSignal,
  ): Promise<ChildRunResult> {
    const cancel = () => {
      // A cancellation that could not be stored is logged and repeated where it began.
      void this.cancellationOf(runId).catch(() => undefined);
    };
    signal.addEventListener('abort', cancel, { once: true });
    if (signal.aborted) cancel();
    await execution;
    signal.removeEventListener('abort', cancel);
    await this.pendingCancellations.get(runId)?.catch(() => undefined);
    const run = await this.runs.findMetadataByOwnerAndId(ownerUserId, runId);
    if (run?.status === AutomationRunStatus.Success)
      return { runId, status: 'success', error: null };
    const isCanceled =
      run?.status === AutomationRunStatus.Canceled || signal.aborted;
    return {
      runId,
      status: isCanceled ? 'canceled' : 'failed',
      error: run?.error ?? 'Rebroid could not store how the run ended.',
    };
  }

  /** Stores a run, which reserves its machine. */
  private async reserve(
    admitted: AdmittedRun,
    child: Partial<QueuedRun> = {},
    userMessage?: { prompt: string; clientMessageId?: string },
    rootRunId?: string,
  ) {
    const { apiGrant } = admitted.options;
    const { targetHostId = deviceHostId, targetDeviceId } = admitted.record;
    try {
      return await this.claims.during(
        [{ targetHostId, targetDeviceId }],
        { rootRunId, replaces: false },
        () =>
          this.events.enqueueRun(
            { ...admitted.record, ...child },
            userMessage,
            ...(apiGrant ? ([apiGrant] as const) : []),
          ),
      );
    } catch (error) {
      if (
        error instanceof AutomationRunTargetConflictError ||
        error instanceof MachineClaimedError
      )
        throw machineBusyError(this.targets, admitted);
      throw error;
    }
  }

  /** Whether the run does the steps that always run at its end, which another stop ends. */
  isCleaningUp(runId: string): boolean {
    const active = this.activeRuns.get(runId);
    if (!active) return false;
    if (active.end.isCleaningUp) return true;
    // A run that was stopped first waits for the end of the one that it started.
    return (
      this.pendingCancellations.has(runId) &&
      this.activeChildren(runId).some((childId) => this.isCleaningUp(childId))
    );
  }

  private activeChildren(runId: string) {
    return [...this.activeRuns].flatMap(([id, { parentRunId }]) =>
      parentRunId === runId ? [id] : [],
    );
  }

  /**
   * Ends the clean-up of a canceled run that goes on now or comes next. That of a run that it waits for comes before
   * its own. Answers whether there is one.
   */
  private endCleanUp(runId: string): boolean {
    const end = this.activeRuns.get(runId)?.end;
    if (!end) return false;
    const ofChildren = this.activeChildren(runId).map((childId) =>
      this.endCleanUp(childId),
    );
    if (ofChildren.includes(true) && !end.isCleaningUp) return true;
    end.stop();
    return end.isAwaited;
  }

  async cancel(ownerUserId: string, runId: string) {
    const run = await this.runs.findMetadataByOwnerAndId(ownerUserId, runId);
    if (!run) {
      throw new NotFoundException(`Automation run "${runId}" was not found.`);
    }
    if (terminalStatuses.has(run.status)) return run;

    // The first stop lets the run clean up. The next one ends that, however early it comes.
    const end = this.activeRuns.get(runId)?.end;
    if (this.pendingCancellations.has(runId)) this.endCleanUp(runId);
    else if (end?.isCleaningUp) end.stop();
    const canceled = await this.cancellationOf(runId);
    return (
      canceled ??
      (await this.runs.findMetadataByOwnerAndId(ownerUserId, runId)) ??
      run
    );
  }

  private cancellationOf(runId: string) {
    return (
      this.pendingCancellations.get(runId) ?? this.beginCancellation(runId)
    );
  }

  private beginCancellation(runId: string) {
    // A queued run can be canceled while enqueue is still publishing its event.
    const alreadyTracked = this.activeRuns.has(runId);
    const active = this.getOrCreateActiveRun(runId);
    const cancellation = Promise.resolve().then(async () => {
      active.abortController.abort();
      // Keep the run's reservation while admitted operations settle.
      await active.targetWork.settled();
      if (active.end.isAwaited) await active.execution;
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
      refusal,
    }: Pick<AdmittedRun, 'runnable' | 'options' | 'refusal'>,
    child?: { parent: ParentRun; block?: BlockRun },
  ) {
    const active = this.getOrCreateActiveRun(runId);
    active.parentRunId = child?.parent.run.id;
    const abortSignal = active.abortController.signal;
    const execution = this.execution
      .execute({
        runId,
        automationId: runnable.entity.id,
        // A child run does what its parent was going to do, whatever becomes of the saved workflow.
        ...((child ||
          targetOptions.apiGrant ||
          targetOptions.draftDefinition ||
          targetOptions.inputs ||
          targetOptions.shortcutInvocation ||
          targetOptions.assertWebhookGrant) && { capturedWorkflow: runnable }),
        targetOptions,
        refusal,
        abortSignal,
        admitTargetWork: active.targetWork.admit,
        end: active.end,
        startChild: this.startChild,
        ...child,
      })
      .catch((error: unknown) => {
        this.logger.error(
          `Automation execution dispatch failed for ${runId}: ${error instanceof Error ? error.message : String(error)}`,
        );
      })
      .finally(() => this.activeRuns.delete(runId));
    active.execution = execution;
    // Dispatch happens inside the admitted enqueue, so a restore waits for the whole run.
    this.admission.track(
      'workflow_run',
      `workflow run ${runId} (${runnable.entity.name})`,
      execution,
    );
    return execution;
  }

  private getOrCreateActiveRun(runId: string) {
    const current = this.activeRuns.get(runId);
    if (current) return current;

    const abortController = new AbortController();
    const active: ActiveRun = {
      abortController,
      targetWork: new TargetWork(abortController.signal),
      end: new AutomationRunEnd(),
    };
    this.activeRuns.set(runId, active);
    return active;
  }
}
