import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { containerCommandUses } from '@rebroid/core/automation/command-registry';
import {
  commandOutputWithheld,
  commandTimeoutMessage,
  containerChangeUnanswered,
  containerFailures,
} from '@rebroid/core/automation/container-failures';
import { machineUnavailable } from '@rebroid/core/automation/schedule-skips';
import { containerEngineHostId } from '@rebroid/core/automation/target-capabilities';
import type { ContainerCommandsPort } from '../../docker/contracts/container-commands.port';
import {
  DOCKER_WORKLOAD_CONTAINERS,
  WorkloadContainerError,
  type DockerWorkloadContainersPort,
  type WorkloadContainerAction,
  type WorkloadContainerRef,
} from '../../docker/contracts/docker-workload-containers.port';
import { DOCKER_FEATURE } from '../../feature-flags/feature-flag.registry';
import {
  FeatureDisabledException,
  FeatureFlagsService,
} from '../../feature-flags/feature-flags.service';
import {
  requireAwaitedState,
  StepExpiredError,
  TargetOperationError,
  type MachinePowerPort,
} from '../../workflow-targets/contracts/machine-ports';
import {
  WORKFLOW_TARGETS,
  type AdmitTarget,
  type AdmittedTarget,
  type ContainerTarget,
  type PreparedTarget,
  type PrepareTarget,
  type TargetAdapters,
  type WorkflowTargetProvider,
  type WorkflowTargetsPort,
} from '../../workflow-targets/contracts/workflow-targets.port';
import {
  ContainerActivityService,
  type ContainerActivity,
} from './container-activity.service';
import {
  containerOperationFailure,
  containerRefusal,
} from './container-failure';
import { waitForContainerState } from './container-state-wait';
import { untilStepExpires } from './until-step-expires';

/** What the web app's audit log takes of a name. */
const maxReportedNameLength = 200;

/** One run's hold on a container, and as whose work it is reported. */
interface HeldContainer {
  ref: WorkloadContainerRef;
  removedWhenOff: boolean;
  work: Pick<ContainerActivity, 'userId' | 'workflowName' | 'runId'>;
}

const outcomeOf = (error: unknown) =>
  error instanceof TargetOperationError && error.outcome !== 'uncertain'
    ? 'failed'
    : 'uncertain';

/**
 * Runs workflows on Docker containers that are not Rebroid's own. Containers
 * have no owner, so only administrators may, which web decides: before the
 * engine is asked for anything, and again before every step.
 */
@Injectable()
export class ContainerWorkflowTargetProvider implements WorkflowTargetProvider<ContainerTarget> {
  readonly kind = 'container';
  readonly noun = 'a container';
  readonly feature = DOCKER_FEATURE;
  readonly featureOffMessage = machineUnavailable.dockerOff;
  readonly busyMessage = machineUnavailable.containerBusy;
  readonly authorizeBeforeAdmission = {
    refused: machineUnavailable.containerNotAllowed,
  };

  constructor(
    @Inject(WORKFLOW_TARGETS) registry: WorkflowTargetsPort,
    @Inject(DOCKER_WORKLOAD_CONTAINERS)
    private readonly containers: DockerWorkloadContainersPort,
    private readonly features: FeatureFlagsService,
    private readonly activity: ContainerActivityService,
  ) {
    registry.register(this);
  }

  async admit({
    target: { name, id: pickedId },
  }: AdmitTarget<ContainerTarget>): Promise<AdmittedTarget> {
    this.assertFeatureOn();
    const { id } = await this.containers.find(name).catch(rethrowRefusal);
    if (pickedId && pickedId !== id)
      throw new ConflictException(containerFailures.replaced);
    return {
      targetKind: this.kind,
      targetHostId: containerEngineHostId,
      targetAttachmentId: id,
    };
  }

  async prepare({
    target: { name, id },
    ownerUserId,
    runId,
    workflowName,
    authorization,
    signal,
    onPhase,
  }: PrepareTarget<ContainerTarget>): Promise<PreparedTarget> {
    signal.throwIfAborted();
    await onPhase?.({
      phase: 'checking-container',
      message: 'Checking the container.',
    });
    const assertHeld = (during?: AbortSignal) => {
      during?.throwIfAborted();
      this.assertFeatureOn();
    };
    assertHeld(signal);
    const authorize = (during?: AbortSignal, command?: string) =>
      authorization.authorize(
        { operation: 'attach', ...(command && { command }) },
        during,
      );
    const { canUseInternet, defaultAiCapabilities } = await authorize(signal);
    await authorization.assertWebhookGrant();
    assertHeld(signal);
    if (!id) throw new ConflictException(containerFailures.replaced);
    const { removedWhenOff } = await this.containers
      .read({ id, name }, signal)
      .catch(rethrowRefusal);

    const adapters = this.adaptersFor(
      {
        ref: { id, name },
        removedWhenOff,
        work: {
          userId: ownerUserId,
          workflowName: workflowName.slice(0, maxReportedNameLength),
          runId,
        },
      },
      authorize,
    );
    return {
      grant: { canUseInternet, defaultAiCapabilities },
      binding: { targetProfileMode: null, targetProfileName: null },
      conditionValues: () => {
        this.assertFeatureOn();
        return { targetDeviceId: name, target: { id, name, kind: this.kind } };
      },
      adapters: () => adapters,
      authorizesEveryStep: true,
      reauthorize: async (during, command) => {
        await authorize(during, command);
      },
      holdsDuring: () => true,
      use: async (_grant, during, operation) => {
        assertHeld(during);
        return operation(adapters);
      },
      confirm: async (during) => {
        await authorize(during);
        assertHeld(during);
      },
    };
  }

  private adaptersFor(
    container: HeldContainer,
    authorize: (signal?: AbortSignal, command?: string) => Promise<unknown>,
  ): TargetAdapters {
    const change = (
      action: WorkloadContainerAction,
      subject: string,
      signal?: AbortSignal,
    ) => this.change(container, action, subject, authorize, signal);
    const power: MachinePowerPort = {
      start: async (signal) => ({
        alreadyRunning: !(await change('start', 'The start', signal)),
      }),
      shutdown: async (signal) => {
        await change('stop', 'The shutdown', signal);
      },
      forceOff: async (signal) => {
        await change('kill', 'Forcing the container off', signal);
      },
      restart: async (signal) => {
        await change('restart', 'The restart', signal);
      },
      pause: async (signal) => ({
        alreadyPaused: !(await change('pause', 'The pause', signal)),
      }),
      resume: async (signal) => ({
        alreadyRunning: !(await change('unpause', 'Resuming', signal)),
      }),
    };
    const commands: ContainerCommandsPort = {
      run: async (command, { timeoutMs, signal }) => {
        const output = await this.reported(
          container,
          'exec',
          (onSent) =>
            this.containers
              .run(container.ref, command, {
                timeoutMs,
                signal,
                assertAllowed: () => this.assertFeatureOn(),
                onSent,
              })
              .catch((error: unknown) => {
                throw commandFailure(error, timeoutMs);
              }),
          {
            signal,
            left: commandTimeoutMessage,
            endOf: ({ exitCode }) => ({
              exitCode,
              outcome: exitCode === 0 ? 'succeeded' : 'failed',
            }),
          },
        );
        // The command can outlast the rights of its account, who then may not read what it printed.
        const withheld = (options?: ErrorOptions) =>
          new StepExpiredError(
            commandOutputWithheld(output.exitCode),
            'failed',
            { ...options, data: { exitCode: output.exitCode } },
          );
        await untilStepExpires(
          authorize(signal, containerCommandUses),
          signal,
          () => withheld(),
        ).catch((error: unknown) => {
          throw withheld({ cause: error });
        });
        return output;
      },
    };
    return {
      power,
      commands,
      logs: {
        read: (options) =>
          this.containers
            .readLogs(container.ref, options)
            .catch((error: unknown) => {
              throw containerOperationFailure('Reading the log', error);
            }),
      },
      state: {
        read: async (signal) => {
          const { state, health } = await this.containers
            .read(container.ref, signal)
            .catch((error: unknown) => {
              throw containerOperationFailure('Reading the state', error);
            });
          return { state: state === 'off' ? 'shut-off' : state, health };
        },
        waitFor: async (state, options) =>
          waitForContainerState({
            containers: this.containers,
            ref: container.ref,
            removedWhenOff: container.removedWhenOff,
            state: requireAwaitedState(this.kind, state),
            ...options,
            assertAllowed: () => this.assertFeatureOn(),
          }),
      },
    };
  }

  /** Whether the container had to be changed. A signal ends it only until it is sent. */
  private async change(
    container: HeldContainer,
    action: WorkloadContainerAction,
    subject: string,
    authorize: (signal?: AbortSignal) => Promise<unknown>,
    signal?: AbortSignal,
  ) {
    const { changed } = await this.reported(
      container,
      action,
      (onSent) =>
        this.containers
          .change(container.ref, action, {
            signal,
            // The change can wait for its turn longer than the account keeps its rights.
            assertAllowed: async (during) => {
              await authorize(during);
              this.assertFeatureOn();
            },
            onSent,
          })
          .catch((error: unknown) => {
            throw containerOperationFailure(subject, error);
          }),
      {
        signal,
        left: (timeoutMs) => containerChangeUnanswered(subject, timeoutMs),
      },
    );
    return changed;
  }

  /**
   * Runs one operation and reports how it ended, once it was sent to the
   * engine. A step whose time limit passes after that says what it left.
   */
  private reported<T>(
    { ref, work }: HeldContainer,
    action: ContainerActivity['action'],
    operation: (onSent: () => void) => Promise<T>,
    {
      signal,
      left,
      endOf = () => ({ outcome: 'succeeded' }),
    }: {
      signal?: AbortSignal;
      left: (timeoutMs: number) => string;
      endOf?: (result: T) => Pick<ContainerActivity, 'outcome' | 'exitCode'>;
    },
  ): Promise<T> {
    let sent = false;
    const report = (end: Pick<ContainerActivity, 'outcome' | 'exitCode'>) => {
      if (!sent) return;
      this.activity.report({
        action,
        ...end,
        containerId: ref.id,
        containerName: ref.name,
        ...work,
        at: new Date().toISOString(),
      });
    };
    const run = async () => {
      try {
        const result = await operation(() => {
          sent = true;
        });
        report(endOf(result));
        return result;
      } catch (error) {
        report({ outcome: outcomeOf(error) });
        throw error;
      }
    };
    return untilStepExpires(run(), signal, (timeoutMs) =>
      sent ? new StepExpiredError(left(timeoutMs), 'uncertain') : null,
    );
  }

  private assertFeatureOn() {
    // Not `assertEnabled`: a missing engine must say the same as Docker turned off.
    if (!this.features.isEnabled(this.feature))
      throw new FeatureDisabledException(this.feature, this.featureOffMessage);
  }
}

const rethrowRefusal = (error: unknown): never => {
  throw containerRefusal(error);
};

const commandFailure = (error: unknown, timeoutMs: number) =>
  error instanceof WorkloadContainerError && error.reason === 'timeout'
    ? new TargetOperationError(commandTimeoutMessage(timeoutMs), 'uncertain', {
        cause: error,
        timedOut: true,
      })
    : containerOperationFailure('The command', error);
