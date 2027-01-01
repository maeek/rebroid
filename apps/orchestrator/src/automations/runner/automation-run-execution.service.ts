import type { AutomationDefinitionStep } from '@rebroid/core/automation/definition';
import { storedTargetOf } from '@rebroid/core/automation/stored-target';
import { valueInputs } from '@rebroid/core/automation/workflow-inputs';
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
  type TargetPreparationPhase,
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
import { assertTargetRuns } from './assert-target-runs';
import { AutomationTargetRelease } from './automation-target-release';
import {
  AutomationAuthorizationError,
  AutomationRunAuthorizationService,
} from './automation-run-authorization.service';
import { automationPublicFailure } from './automation-public-failure';
import { AutomationEgressRoutesService } from '../egress/automation-egress-routes.service';
import type {
  AdmitAutomationTargetWork,
  AutomationRunTargetOptions,
} from './automation-runner-options';
import {
  targetAuthorizationOf,
  workflowTargetOf,
} from './automation-target-request';

interface AutomationRunExecutionInput {
  runId: string;
  automationId: string;
  capturedWorkflow?: RunnableAutomation;
  abortSignal: AbortSignal;
  targetOptions: AutomationRunTargetOptions;
  admitTargetWork: AdmitAutomationTargetWork;
}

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

      if (queuedRun.trigger === AutomationRunTrigger.Schedule)
        assertUnattendedWorkflow(runnable.definition);
      // AI can be turned off, or the workflow edited, after the run was admitted.
      this.assertAiAvailable(runnable);
      await input.targetOptions.assertInputBindings?.();
      await this.assertEgressRoutesAvailable(input, runnable);
      const target = await this.prepareTarget(input, queuedRun, runnable);
      targetRelease.hold(target.release);
      if (input.abortSignal.aborted) return;
      this.assertAiAvailable(runnable);
      // Starting the device can take a while; a gateway may be gone by now.
      await this.assertEgressRoutesAvailable(input, runnable);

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
      const execute = (steps: AutomationDefinitionStep[], path: string) =>
        this.stepExecutor.executeSteps(steps, state, run, {
          path,
          abortSignal: input.abortSignal,
          admitTargetWork: input.admitTargetWork,
        });
      const { steps } = runnable.definition.spec;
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
        !input.abortSignal.aborted &&
        (await showsScreen(target, input.abortSignal))
      )
        await execute(closing, 'closing');
      if (input.abortSignal.aborted) return;
      if (!execution.failed) await target.confirm?.(input.abortSignal);
      await targetRelease.releaseThenFinish(() =>
        this.finishRun(
          run.id,
          execution.failed
            ? AutomationRunStatus.Failed
            : AutomationRunStatus.Success,
          execution.failed ? run.error : null,
        ),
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
      this.logger.error(
        `Automation run ${input.runId} failed unexpectedly: ${getErrorMessage(error)}`,
      );
    } finally {
      await targetRelease.release();
      endExecution?.();
      this.ephemeralAutomations.delete(input.automationId);
    }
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
    return provider.prepare({
      runId: queuedRun.id,
      workflowName: runnable.entity.name,
      ownerUserId,
      target,
      definition,
      needsOf: this.commands.needsOf,
      authorization: targetAuthorizationOf(
        this.authorization,
        { ownerUserId, target, definition },
        input.targetOptions,
      ),
      signal: input.abortSignal,
      admitWork: input.admitTargetWork,
      onPhase: runnable.ephemeral
        ? undefined
        : (phase) => this.recordPreparationPhase(input, queuedRun, phase),
    });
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
    target: PreparedTarget,
  ): AutomationExecutionState {
    return {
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
        target: runTarget(run),
      },
      outputsByStepId: new Map(),
    };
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

/** The machine of a run as a field of a step names it. */
const runTarget = ({
  targetKind = 'managed',
  targetHostId = '',
  targetDeviceId,
}: AutomationRun) =>
  storedTargetOf({
    targetKind:
      targetKind === 'managed' || targetKind === 'external' ? null : targetKind,
    targetHostId,
    targetDeviceId,
  });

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
