import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { machineUnavailable } from '@rebroid/core/automation/schedule-skips';
import { containerWorkspaceHostId } from '@rebroid/core/automation/target-capabilities';
import type { WorkspaceState } from '@rebroid/core/contracts/container-workspaces';
import { waitForOperation } from '../../common/wait-for-operation';
import {
  FeatureDisabledException,
  FeatureFlagsService,
} from '../../feature-flags/feature-flags.service';
import {
  STREAM_RELAY,
  type StreamRelayPort,
} from '../../stream-relay/contracts/stream-relay.port';
import {
  type MachinePowerPort,
  type MachineReading,
  requireAwaitedState,
  StepExpiredError,
  StepTimeLimitError,
  TargetOperationError,
} from '../../workflow-targets/contracts/machine-ports';
import {
  type AdmitTarget,
  type AdmittedTarget,
  type ContainerWorkspaceTarget,
  type FoundTarget,
  type PreparedTarget,
  type PrepareTarget,
  type TargetAdapters,
  type TargetAuthorization,
  WORKFLOW_TARGETS,
  type WorkflowTargetProvider,
  type WorkflowTargetsPort,
} from '../../workflow-targets/contracts/workflow-targets.port';
import { ContainerWorkspacesService } from '../lifecycle/container-workspaces.service';
import { WorkspaceChanges } from '../lifecycle/workspace-changes';
import { WorkspaceStatus } from '../lifecycle/workspace-status';
import type { Caller } from '../scope/caller';
import { WorkspaceScreenHolds } from '../streams/workspace-screen-holds';
import { WorkspaceStreamTargets } from '../streams/workspace-stream-targets';
import { CONTAINER_WORKSPACES_FEATURE } from '../workspace-kind';
import { waitForWorkspaceState } from './container-workspace-state-wait';
import { RunScreen } from './run-screen';

/** One run's hold on a workspace. */
interface HeldWorkspace {
  id: string;
  /** Whom the run acts for: the owner, and nobody else. */
  caller: Caller;
  /** As it was last seen, for conditions. */
  name: string;
  authorization: TargetAuthorization;
  screen: RunScreen;
}

const readingOf: Record<WorkspaceState, MachineReading['state']> = {
  running: 'running',
  stopped: 'shut-off',
  starting: 'other',
  stopping: 'other',
  removing: 'other',
  unknown: 'other',
};

const cannotPause = async (): Promise<never> => {
  throw new TargetOperationError(
    'A container workspace cannot be paused.',
    'unsupported',
  );
};

const ownerOf = (userId: string): Caller => ({ userId, scope: 'owner' });

/**
 * Runs workflows on container workspaces. A run acts for the owner of the
 * workspace and for nobody else, so an administrator's workflow cannot use the
 * workspace of another account. A start obeys the template and the limits of
 * the owner as it does when they click it.
 */
@Injectable()
export class ContainerWorkspaceWorkflowTargetProvider implements WorkflowTargetProvider<ContainerWorkspaceTarget> {
  readonly kind = 'container-workspace';
  readonly noun = 'a container workspace';
  readonly feature = CONTAINER_WORKSPACES_FEATURE;
  readonly featureOffMessage = machineUnavailable.containerWorkspacesOff;
  readonly busyMessage = machineUnavailable.containerWorkspaceBusy;

  constructor(
    @Inject(WORKFLOW_TARGETS) registry: WorkflowTargetsPort,
    private readonly features: FeatureFlagsService,
    private readonly workspaces: ContainerWorkspacesService,
    private readonly status: WorkspaceStatus,
    private readonly changes: WorkspaceChanges,
    private readonly targets: WorkspaceStreamTargets,
    private readonly holds: WorkspaceScreenHolds,
    @Inject(STREAM_RELAY) private readonly relay: StreamRelayPort,
  ) {
    registry.register(this);
  }

  async find(
    { id }: ContainerWorkspaceTarget,
    ownerUserId: string,
  ): Promise<FoundTarget> {
    await this.usable(ownerOf(ownerUserId), id);
    return { offer: this.kind };
  }

  async admit({
    target: { id },
    ownerUserId,
    unattended = false,
  }: AdmitTarget<ContainerWorkspaceTarget>): Promise<AdmittedTarget> {
    await this.usable(ownerOf(ownerUserId), id).catch((error: unknown) => {
      if (unattended && error instanceof NotFoundException)
        throw new NotFoundException(machineUnavailable.containerWorkspaceLost);
      throw error;
    });
    return { targetKind: this.kind, targetHostId: containerWorkspaceHostId };
  }

  async prepare({
    target: { id },
    ownerUserId,
    authorization,
    signal,
    onPhase,
  }: PrepareTarget<ContainerWorkspaceTarget>): Promise<PreparedTarget> {
    const caller = ownerOf(ownerUserId);
    signal.throwIfAborted();
    const { name } = await this.usable(caller, id);
    const held: HeldWorkspace = {
      id,
      caller,
      name,
      authorization,
      screen: new RunScreen({
        relay: this.relay,
        findLive: async () => {
          this.assertFeatureOn();
          return this.targets.find(caller, id);
        },
        hold: ({ target }, during) => this.holds.hold(id, target, during),
      }),
    };
    await onPhase?.({
      phase: 'checking-container-workspace',
      message: 'Checking the container.',
    });
    const authorize = (during?: AbortSignal, command?: string) =>
      authorization.authorize(
        { operation: 'attach', ...(command && { command }) },
        during,
      );
    const { canUseInternet, defaultAiCapabilities } = await authorize(signal);
    await authorization.assertWebhookGrant();
    await this.refresh(held, signal);

    const adapters = this.adaptersFor(held);
    return {
      grant: { canUseInternet, defaultAiCapabilities },
      binding: { targetProfileMode: null, targetProfileName: null },
      conditionValues: () => {
        this.assertFeatureOn();
        return {
          targetDeviceId: id,
          target: { id, name: held.name, kind: this.kind },
        };
      },
      adapters: () => adapters,
      reauthorize: async (during, command) => {
        await authorize(during, command);
      },
      // A run that only waits would else keep a workspace its account has lost.
      holdsDuring: () => true,
      use: async (_grant, during, operation) => {
        await this.refresh(held, during);
        return operation(adapters);
      },
      confirm: async (during) => {
        await authorize(during);
        await this.refresh(held, during);
      },
      release: () => held.screen.release(),
    };
  }

  private adaptersFor(held: HeldWorkspace): TargetAdapters {
    const { screen, pointer, text, desktopInput } = held.screen;
    const stop = (signal?: AbortSignal) => this.stop(held, signal);
    const power: MachinePowerPort = {
      start: (signal) => this.start(held, signal),
      shutdown: stop,
      forceOff: stop,
      restart: async (signal) => {
        await stop(signal);
        await this.start(held, signal).catch((error: unknown) => {
          if (signal?.aborted || error instanceof TargetOperationError)
            throw error;
          throw new TargetOperationError(
            'The container was stopped and could not be started again.',
            'failed',
            { cause: error },
          );
        });
      },
      pause: cannotPause,
      resume: cannotPause,
    };
    return {
      power,
      screen,
      pointer,
      text,
      desktopInput,
      state: {
        read: async (signal) => {
          const state = await this.stateNow(held, signal);
          if (state === 'unknown')
            throw new TargetOperationError(
              machineUnavailable.containerEngineAway,
              'failed',
            );
          return { state: readingOf[state], health: null };
        },
        waitFor: (state, options) =>
          waitForWorkspaceState({
            id: held.id,
            state: requireAwaitedState(this.kind, state),
            ...options,
            changes: this.changes,
            read: () => this.stateNow(held, options.signal),
          }),
      },
    };
  }

  /** Starts the workspace as its owner may at this moment. Returns once it runs. */
  private async start(held: HeldWorkspace, signal?: AbortSignal) {
    const { id, caller, authorization } = held;
    if ((await this.stateNow(held, signal)) === 'running')
      return { alreadyRunning: true };
    const { maxOpenApps, groupIds } = await authorization.authorize(
      { operation: 'start' },
      signal,
    );
    await this.refresh(held, signal);
    await this.workspaces.start({ ...caller, groupIds }, maxOpenApps, id);
    await this.settled(held, 'start', signal);
    return { alreadyRunning: false };
  }

  /** Files that the workspace does not keep go with it, as at every stop. */
  private async stop(held: HeldWorkspace, signal?: AbortSignal) {
    await this.refresh(held, signal);
    await this.workspaces.stop(held.caller, held.id);
    await this.settled(held, 'stop', signal);
  }

  /**
   * Waits for the change that was just begun. It belongs to the workspace, as
   * when a person clicks it, so it goes on when the run or its step ends first.
   */
  private async settled(
    { id }: HeldWorkspace,
    change: 'start' | 'stop',
    signal?: AbortSignal,
  ) {
    const operation = this.status.operation(id);
    if (!operation) return;
    const done = signal
      ? await waitForOperation(operation.done, signal).catch(
          (error: unknown) => {
            const reason: unknown = signal.reason;
            if (!(reason instanceof StepTimeLimitError)) throw error;
            throw new StepExpiredError(
              `The step timed out after ${reason.timeoutMs / 1_000} s, before the ${change} was finished. The container goes on with it.`,
              'uncertain',
              { cause: reason },
            );
          },
        )
      : await operation.done;
    if (done) return;
    const problem = this.status.problem(id);
    throw new TargetOperationError(
      `The ${change} failed: ${problem?.message ?? 'another change of the container took its place.'}`,
      'failed',
    );
  }

  /** The state as the engine has it now. */
  private async stateNow(
    { id, caller }: HeldWorkspace,
    signal?: AbortSignal,
  ): Promise<WorkspaceState> {
    this.assertFeatureOn();
    const { state } = await this.workspaces.get(caller, id);
    signal?.throwIfAborted();
    return state;
  }

  /** Checked before every operation: the feature, and that the owner still has the workspace. */
  private async refresh(held: HeldWorkspace, signal?: AbortSignal) {
    signal?.throwIfAborted();
    ({ name: held.name } = await this.usable(held.caller, held.id));
    signal?.throwIfAborted();
  }

  private usable(caller: Caller, id: string) {
    this.assertFeatureOn();
    return this.workspaces.visible(caller, id);
  }

  private assertFeatureOn() {
    // A run ends with these words, so they do not name the feature by its key.
    if (!this.features.isEnabled(this.feature))
      throw new FeatureDisabledException(this.feature, this.featureOffMessage);
  }
}
