import {
  visitAutomationSteps,
  type AutomationDefinition,
  type AutomationDefinitionStep,
} from '@rebroid/core/automation/definition';
import { isManagementStep } from '@rebroid/core/automation/management/action';
import type { RunOrigin } from '@rebroid/core/automation/management/act-contract';
import {
  deviceHostId,
  storedTargetOf,
} from '@rebroid/core/automation/stored-target';
import { valueInputs } from '@rebroid/core/automation/workflow-inputs';
import { workflowRunUses } from '@rebroid/core/automation/workflow-run-step';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { getErrorMessage } from '../../common/error-message';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import {
  assertUnattendedWorkflow,
  workflowUsesAi,
} from './automation-runner-policy';
import {
  WORKFLOW_TARGETS,
  type PreparedTarget,
  type PrepareTarget,
  type TargetPreparationPhase,
  type WorkflowTarget,
  type WorkflowTargetsPort,
} from '../../workflow-targets/contracts/workflow-targets.port';
import {
  AutomationRun,
  AutomationRunStatus,
  AutomationRunTrigger,
} from '../entities/automation-run.entity';
import { AutomationRunEventBus } from '../events/automation-run-event-bus.service';
import { AutomationRunsRepository } from '../persistence/automation-runs.repository';
import { AutomationRunnableResolverService } from './automation-runnable-resolver.service';
import type { RunnableAutomation } from './automation-runnable';
import { AutomationExecutionState } from './automation-runner-execution.types';
import { AutomationStepExecutorService } from './automation-step-executor.service';
import { EphemeralAutomationRegistryService } from './ephemeral-automation-registry.service';
import { MetricsService } from '../../metrics/metrics.service';
import { AutomationCommandRegistryService } from '../commands/automation-command-registry.service';
import { RunManagement } from '../management/run-management';
import { admitWorkflowTarget } from './admit-workflow-target';
import { assertTargetRuns } from './assert-target-runs';
import { AutomationTargetRelease } from './automation-target-release';
import {
  AutomationAuthorizationError,
  AutomationRunAuthorizationService,
} from './automation-run-authorization.service';
import {
  alwaysStepOf,
  isAlways,
  type AutomationRunEnd,
} from './automation-run-end';
import { joinReasons } from './automation-runner-results';
import type { BlockRun, ParentRun, StartChildRun } from './child-runs';
import { HeldTarget } from './held-target';
import { TargetWork } from './target-work';
import { automationPublicFailure } from './automation-public-failure';
import { AutomationEgressRoutesService } from '../egress/automation-egress-routes.service';
import type {
  AdmitAutomationTargetWork,
  AutomationRunTargetOptions,
} from './automation-runner-options';
import {
  targetAuthorizationOf,
  withWorkflowMark,
  workflowTargetOf,
  type RunGrants,
} from './automation-target-request';

interface AutomationRunExecutionInput {
  runId: string;
  automationId: string;
  capturedWorkflow?: RunnableAutomation;
  abortSignal: AbortSignal;
  end: AutomationRunEnd;
  targetOptions: AutomationRunTargetOptions;
  /** Why the run was stored without its machine. */
  refusal?: Error;
  admitTargetWork: AdmitAutomationTargetWork;
  startChild: StartChildRun;
  /** Set for a run that a step of another run started. */
  parent?: ParentRun;
  block?: BlockRun;
}

/** How a run went. The runner stores a cancellation itself. */
interface RunOutcome {
  outcome: 'success' | 'failed' | 'canceled';
  error: string | null;
  data?: Record<string, unknown>;
}

const canceled: RunOutcome = {
  outcome: 'canceled',
  error: 'Canceled by user.',
};

/** How long the end of a run waits for the answer to a change that its step no longer waits for. */
const lateAnswerLimitMs = 2 * 60_000;
const cleanUpLimitMs = 10 * 60_000;

/** Whether a run has anything to do after its last step, or after a cancellation. */
const needsEnd = ({ spec }: AutomationDefinition) => {
  let isNeeded = false;
  visitAutomationSteps(spec.steps, (step) => {
    isNeeded ||=
      'uses' in step
        ? isManagementStep(step.uses) || step.uses === workflowRunUses
        : step.type === 'always' || step.type === 'machines';
  });
  return isNeeded;
};

@Injectable()
export class AutomationRunExecutionService {
  private readonly logger = new Logger(AutomationRunExecutionService.name);

  constructor(
    private readonly runs: AutomationRunsRepository,
    private readonly events: AutomationRunEventBus,
    private readonly runnableResolver: AutomationRunnableResolverService,
    private readonly stepExecutor: AutomationStepExecutorService,
    @Inject(WORKFLOW_TARGETS)
    private readonly targets: WorkflowTargetsPort,
    private readonly ephemeralAutomations: EphemeralAutomationRegistryService,
    private readonly metrics: MetricsService,
    private readonly features: FeatureFlagsService,
    private readonly egressRoutes: AutomationEgressRoutesService,
    private readonly authorization: AutomationRunAuthorizationService,
    private readonly commands: AutomationCommandRegistryService,
  ) {}

  async execute(input: AutomationRunExecutionInput) {
    let endExecution: (() => void) | undefined;
    const targetRelease = new AutomationTargetRelease((error) => {
      this.logger.warn(
        `Could not disconnect the device for automation run ${input.runId}: ${getErrorMessage(error)}`,
      );
    });
    try {
      const admitted = await this.admitQueuedRun(input);
      if (!admitted) return;
      const { queuedRun, runnable } = admitted;
      const taken = await this.takeTarget(
        input,
        queuedRun,
        runnable,
        targetRelease,
      );
      if (!taken) return;
      const { target, refused } = taken;

      // From here on a cancellation waits for what web still does and for the steps that always run.
      input.end.isAwaited = needsEnd(runnable.definition);
      const run = await this.startRun(queuedRun, target);
      if (
        run?.status !== AutomationRunStatus.Running ||
        input.abortSignal.aborted
      )
        return;
      endExecution = this.metrics.beginAutomationRunExecution();

      const state = this.executionState(
        input,
        queuedRun,
        runnable,
        run,
        target,
      );
      const done =
        refused ?? (await this.followSteps(input, runnable, state, run));
      const ending = input.end.isAwaited
        ? await this.cleanUp(input, runnable, state, run, done)
        : done;
      // The runner stores a cancellation, once nothing of the run goes on.
      if (ending.outcome === 'canceled') return;
      const { outcome, error, data } = ending;
      await targetRelease.releaseThenFinish(() =>
        this.finishRun(run.id, outcome, error, data),
      );
    } catch (error) {
      if (input.abortSignal.aborted) return;
      await targetRelease.releaseThenFinish(() =>
        this.finishRun(
          input.runId,
          AutomationRunStatus.Failed,
          automationPublicFailure(error).message,
          authorizationFailureData(error),
        ),
      );
      this.logUnexpected(input.runId, error);
    } finally {
      await targetRelease.release();
      endExecution?.();
      // A run on a machine of a block has the workflow of the run with the block, which goes on.
      if (!input.parent) this.ephemeralAutomations.delete(input.automationId);
    }
  }

  /**
   * Gets the machine of a run. Without it, a run that has steps at its end goes on to them, above all to tell of it.
   * Undefined once the run is canceled.
   */
  private async takeTarget(
    input: AutomationRunExecutionInput,
    queuedRun: AutomationRun,
    runnable: RunnableAutomation,
    targetRelease: AutomationTargetRelease,
  ): Promise<{ target: HeldTarget; refused?: RunOutcome } | undefined> {
    const { definition } = runnable;
    let target: HeldTarget | undefined;
    try {
      if (input.refusal) throw input.refusal;
      if (queuedRun.trigger === AutomationRunTrigger.Schedule)
        assertUnattendedWorkflow(definition);
      // AI can be turned off, or the workflow edited, after the run was admitted.
      this.assertAiAvailable(runnable);
      await input.targetOptions.assertInputBindings?.();
      await this.assertEgressRoutesAvailable(input, runnable);
      const { prepared, prepareAgain } = await this.prepareTarget(
        input,
        queuedRun,
        runnable,
      );
      target = new HeldTarget(prepared, prepareAgain);
      targetRelease.hold(target.release);
      if (input.abortSignal.aborted) return undefined;
      this.assertAiAvailable(runnable);
      // Starting the device can take a while; a gateway may be gone by now.
      await this.assertEgressRoutesAvailable(input, runnable);
      return { target };
    } catch (error) {
      if (
        input.abortSignal.aborted ||
        !alwaysStepOf(definition) ||
        (await this.isUnderWay(input))
      )
        throw error;
      this.logUnexpected(queuedRun.id, error);
      return {
        target: target ?? HeldTarget.neverTaken(queuedRun),
        refused: failureOf(error),
      };
    }
  }

  /** Whether another run of the same workflow has the machine. The steps at the end could undo what that one does. */
  private async isUnderWay({
    refusal,
    automationId,
    targetOptions: { targetHostId = deviceHostId, targetDeviceId },
  }: AutomationRunExecutionInput) {
    if (!refusal || !targetDeviceId) return false;
    const other = await this.runs.findActiveOn({
      targetHostId,
      targetDeviceId,
    });
    return other?.automationId === automationId;
  }

  /** Runs every step but those at the end, and says how that went. Never throws. */
  private async followSteps(
    input: AutomationRunExecutionInput,
    { definition }: RunnableAutomation,
    state: AutomationExecutionState,
    run: AutomationRun,
  ): Promise<RunOutcome> {
    const { abortSignal } = input;
    const { target } = state;
    const execute = (steps: AutomationDefinitionStep[], path: string) =>
      this.stepExecutor.executeSteps(steps, state, run, {
        path,
        abortSignal,
        admitTargetWork: input.admitTargetWork,
      });
    try {
      const steps = definition.spec.steps.filter((step) => !isAlways(step));
      const closing = input.targetOptions.endsWithPicture
        ? steps.slice(-1)
        : [];
      const execution = await execute(
        steps.slice(0, steps.length - closing.length),
        'steps',
      );
      if (
        closing.length > 0 &&
        !execution.failed &&
        !abortSignal.aborted &&
        (await showsScreen(target, abortSignal))
      )
        await execute(closing, 'closing');
      if (abortSignal.aborted) return canceled;
      if (execution.failed) return { outcome: 'failed', error: run.error };
      await target.confirm?.(abortSignal);
      return { outcome: 'success', error: null };
    } catch (error) {
      if (abortSignal.aborted) return canceled;
      this.logUnexpected(run.id, error);
      return failureOf(error);
    }
  }

  /**
   * Goes through the end of a run: waits for changes that web still makes, so
   * that the steps at the end know what was created, and runs those steps. A
   * failure there fails a run that went well. Stopping it once more ends it.
   */
  private async cleanUp(
    input: AutomationRunExecutionInput,
    { definition }: RunnableAutomation,
    state: AutomationExecutionState,
    run: AutomationRun,
    done: RunOutcome,
  ): Promise<RunOutcome> {
    const { management } = state;
    const stop = input.end.begin();
    state.runValues.ending = {
      outcome: done.outcome,
      error: done.error,
      get leftBehind() {
        return management.leftBehind;
      },
    };
    await management.settle(lateAnswerLimitMs, stop);
    const failures: string[] = [];
    const { steps } = definition.spec;
    const index = steps.findIndex(isAlways);
    const always = steps[index];
    if (always && isAlways(always) && !stop.aborted) {
      const limit = AbortSignal.timeout(cleanUpLimitMs);
      const abortSignal = AbortSignal.any([stop, limit]);
      const work = new TargetWork(abortSignal);
      try {
        await this.stepExecutor.executeAlways(always, state, run, {
          path: `steps[${index}]`,
          abortSignal,
          admitTargetWork: work.admit,
          cleanUpFailures: failures,
        });
      } catch (error) {
        this.logUnexpected(run.id, error);
        failures.push(automationPublicFailure(error).message);
      }
      await work.settled();
      if (limit.aborted && !stop.aborted)
        failures.push('It took longer than 10 minutes and was ended.');
      await management.settle(lateAnswerLimitMs, stop);
    }
    if (done.outcome !== 'success') return done;
    if (stop.aborted) return canceled;
    return failures.length === 0
      ? done
      : {
          outcome: 'failed',
          error: `Clean-up failed. ${joinReasons(failures)}`,
        };
  }

  private logUnexpected(runId: string, error: unknown) {
    this.logger.error(
      `Automation run ${runId} failed unexpectedly: ${getErrorMessage(error)}`,
    );
  }

  /** Resolves the workflow and confirms the run is still queued. A vanished workflow fails the run. */
  private async admitQueuedRun(input: AutomationRunExecutionInput) {
    const runnable =
      input.capturedWorkflow ??
      (await this.runnableResolver.resolve(input.automationId));
    const queuedRun = await this.runs.findById(input.runId);
    if (
      queuedRun?.status !== AutomationRunStatus.Queued ||
      input.abortSignal.aborted
    )
      return undefined;
    if (!runnable) {
      await this.finishRun(
        queuedRun.id,
        AutomationRunStatus.Failed,
        'Automation definition is no longer available.',
      );
      return undefined;
    }
    return { queuedRun, runnable };
  }

  private assertAiAvailable(runnable: RunnableAutomation) {
    if (workflowUsesAi(runnable.definition))
      this.features.assertEnabled('feature.ai');
  }

  /** Gateways the workflow names must still exist, and egress gateways be on. */
  private assertEgressRoutesAvailable(
    input: AutomationRunExecutionInput,
    runnable: RunnableAutomation,
  ) {
    return this.egressRoutes.assertRunRoutesAvailable(
      runnable.definition,
      input.targetOptions.inputs,
    );
  }

  private async prepareTarget(
    input: AutomationRunExecutionInput,
    queuedRun: AutomationRun,
    runnable: RunnableAutomation,
  ) {
    const { ownerUserId } = queuedRun;
    const { definition } = runnable;
    const target = workflowTargetOf(queuedRun.targetDeviceId, {
      ...input.targetOptions,
      ...(queuedRun.targetKind &&
        queuedRun.targetKind !== 'managed' && {
          targetKind: queuedRun.targetKind,
          targetHostId: queuedRun.targetHostId,
          targetAttachmentId: queuedRun.targetAttachmentId,
        }),
    });
    const provider = this.targets.providerOf(target.kind);
    // The workflow may have been edited since the run was queued.
    assertTargetRuns(provider, definition, this.commands);
    const { needsOf } = this.commands;
    // An assistant may have changed it since then, too.
    const grants = withWorkflowMark(input.targetOptions, runnable.entity);
    const request = {
      runId: queuedRun.id,
      workflowName: runnable.entity.name,
      ownerUserId,
      definition,
      needsOf,
    };
    const prepare = (
      current: WorkflowTarget,
      waiting: Pick<PrepareTarget, 'signal' | 'admitWork' | 'onPhase'>,
    ) =>
      provider.prepare({
        ...request,
        ...waiting,
        target: current,
        authorization: targetAuthorizationOf(
          this.authorization,
          { ownerUserId, target: current, definition },
          grants,
        ),
      });
    const prepared = await prepare(target, {
      signal: input.abortSignal,
      admitWork: input.admitTargetWork,
      onPhase: runnable.ephemeral
        ? undefined
        : (phase) => this.recordPreparationPhase(input, queuedRun, phase),
    });
    return {
      prepared,
      // A step replaced the machine, and the run goes on with what is there now.
      prepareAgain: async (signal: AbortSignal) => {
        const same = sameMachine(target);
        const { targetAttachmentId } = await admitWorkflowTarget(
          provider,
          this.authorization,
          { target: same, ownerUserId, definition, needsOf },
          grants,
        );
        const isContainer = same.kind === 'container' && targetAttachmentId;
        const again = await prepare(
          isContainer ? { ...same, id: targetAttachmentId } : same,
          // Whoever follows the step waits for this too, so a cancellation does not cut it short.
          { signal, admitWork: (operation) => operation() },
        );
        if (isContainer)
          await this.events.rebindTarget(queuedRun.id, targetAttachmentId);
        return again;
      },
    };
  }

  private async recordPreparationPhase(
    input: AutomationRunExecutionInput,
    queuedRun: AutomationRun,
    { phase, message, data }: TargetPreparationPhase,
  ) {
    if (input.abortSignal.aborted) return;
    try {
      await this.events.emitWhileQueued({
        runId: queuedRun.id,
        ownerUserId: queuedRun.ownerUserId,
        type: 'run.preparing',
        message,
        data: { phase, ...data },
      });
    } catch {
      this.logger.warn(
        `Could not record target preparation for automation run ${queuedRun.id}.`,
      );
    }
  }

  /** Moves the queued run to Running and binds it to the prepared target. */
  private startRun(
    queuedRun: AutomationRun,
    { binding, runtimeKey }: PreparedTarget,
  ) {
    return this.events.transitionRun(queuedRun.id, {
      status: AutomationRunStatus.Running,
      ...(queuedRun.shortcutId &&
        runtimeKey && { shortcutRuntimeKey: runtimeKey }),
      ...binding,
      startedAt: new Date(),
      error: null,
    });
  }

  private executionState(
    input: AutomationRunExecutionInput,
    queuedRun: AutomationRun,
    runnable: RunnableAutomation,
    run: AutomationRun,
    target: HeldTarget,
  ): AutomationExecutionState {
    const options = withWorkflowMark(input.targetOptions, runnable.entity);
    const { parent, block } = input;
    const management = new RunManagement({
      runId: run.id,
      origin: runOrigin(run, options),
      workflow: { id: runnable.entity.id, name: runnable.entity.name },
      held: target,
      assertGrant: async () => options.assertWebhookGrant?.(),
      ...(parent &&
        run.parentStepId && {
          parent: { management: parent.management, stepId: run.parentStepId },
        }),
      block,
    });
    const state: AutomationExecutionState = {
      ...(input.targetOptions.inputs && {
        inputs: input.targetOptions.inputs,
        assertSecretAccess: async () => {
          if (queuedRun.trigger === AutomationRunTrigger.Schedule)
            assertUnattendedWorkflow(runnable.definition);
          await input.targetOptions.assertInputBindings?.();
          await input.targetOptions.assertWebhookGrant?.();
        },
        secretInputs: new Set(
          valueInputs(runnable.definition.spec.inputs)
            .filter((i) => i.type === 'secret')
            .map((i) => i.key),
        ),
      }),
      ...target.grant,
      target,
      runId: run.id,
      trigger: run.trigger,
      targetProfileMode: run.targetProfileMode,
      targetProfileName: run.targetProfileName,
      runValues: {
        startedAt: run.startedAt ?? new Date(),
        target: target.wasTaken ? runTarget(run) : null,
      },
      outputsByStepId: new Map(block?.outputs),
      management,
      asParent: { run, workflow: runnable, options, management, parent },
      startChild: input.startChild,
    };
    target.onHeldAgain = ({ grant, binding }) =>
      Object.assign(state, {
        ...grant,
        targetProfileMode: binding.targetProfileMode,
        targetProfileName: binding.targetProfileName,
      });
    return state;
  }

  private async finishRun(
    runId: string,
    status: 'success' | 'failed',
    error: string | null,
    data?: Record<string, unknown>,
  ) {
    // Routes go back while the run still holds its device.
    await this.egressRoutes.restoreRun(runId);
    const completed = await this.events.transitionRun(
      runId,
      { status, completedAt: new Date(), error },
      data,
    );
    if (completed)
      this.metrics.automationRunFinished(
        completed.trigger,
        completed.status,
        completed.startedAt,
      );
  }
}

/** Who or what the steps of a run act for. */
const runOrigin = (
  { trigger, apiTokenId }: AutomationRun,
  { assistant }: RunGrants,
): RunOrigin => ({
  trigger,
  ...(apiTokenId && { apiTokenId }),
  ...(assistant && { assistant }),
});

/** The machine by what names it, without what was true of it before a step replaced it. */
const sameMachine = (target: WorkflowTarget): WorkflowTarget => {
  if (target.kind === 'container')
    return {
      kind: target.kind,
      name: target.name,
      ...(target.hostId !== undefined && { hostId: target.hostId }),
    };
  return target.kind === 'device'
    ? {
        kind: target.kind,
        id: target.id,
        external: target.external,
        attachmentId: target.attachmentId,
        currentProfileOnly: true,
      }
    : target;
};

/** The machine of a run as a field of a step names it. Null without one. */
const runTarget = ({
  targetKind = 'managed',
  targetHostId = '',
  targetDeviceId,
}: AutomationRun) => {
  if (targetKind === 'none') return null;
  return storedTargetOf({
    targetKind:
      targetKind === 'managed' || targetKind === 'external' ? null : targetKind,
    targetHostId,
    targetDeviceId,
  });
};

/** Whether there is something to see. A machine without a state to read, such as a device, always runs. */
const showsScreen = async (target: PreparedTarget, signal: AbortSignal) => {
  try {
    return await target.use(target.grant, signal, async ({ state }) => {
      const reading = await state?.read(signal);
      return !reading || reading.state === 'running';
    });
  } catch {
    // The steps worked. Whether the run still has its machine is confirmed next.
    return false;
  }
};

const failureOf = (error: unknown): RunOutcome => ({
  outcome: 'failed',
  error: automationPublicFailure(error).message,
  data: authorizationFailureData(error),
});

const authorizationFailureData = (error: unknown) =>
  error instanceof AutomationAuthorizationError
    ? {
        requestId: error.requestId,
        code: error.code,
        service: 'web',
        ...(error.httpStatus === undefined
          ? {}
          : { httpStatus: error.httpStatus }),
      }
    : undefined;
