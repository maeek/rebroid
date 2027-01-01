import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ManagementAction } from '@rebroid/core/automation/management/action';
import type {
  ActDone,
  ActRequest,
} from '@rebroid/core/automation/management/act-contract';
import { managementAction } from '@rebroid/core/automation/management/find-action';
import {
  isSameRef,
  readManagedRef,
  targetOfRef,
} from '@rebroid/core/automation/management/ref';
import { deviceBusy } from '@rebroid/core/automation/run-failures';
import {
  isSameTarget,
  storedTargetColumns,
} from '@rebroid/core/automation/stored-target';
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets';
import { getErrorMessage } from '../../common/error-message';
import {
  StepExpiredError,
  StepTimeLimitError,
  TargetOperationError,
} from '../../workflow-targets/contracts/machine-ports';
import {
  WORKFLOW_TARGETS,
  type WorkflowTargetsPort,
} from '../../workflow-targets/contracts/workflow-targets.port';
import type { AutomationCommandResult } from '../commands/automation-command.types';
import type { ReadValue } from '../definition/field-bindings';
import { resolveManagementInput } from '../definition/management-input';
import { AutomationRunEventBus } from '../events/automation-run-event-bus.service';
import { AutomationRunsRepository } from '../persistence/automation-runs.repository';
import { MachineClaimedError, MachineClaims } from './machine-claims';
import {
  MANAGEMENT_GATEWAY,
  type ActProgress,
  type ManagementGateway,
} from './management-gateway';
import {
  isWrittenObject,
  namedObjects,
  type NamedObject,
} from './named-objects';
import { usedByStarter, type RunManagement } from './run-management';

export interface ManagementStep {
  id: string;
  uses: string;
  with: Record<string, unknown>;
  /** Somebody decided that what it creates stays. */
  keep?: true;
}

interface ManagementStepRun {
  id: string;
  ownerUserId: string;
  /** The machine of the run. Null without one. */
  target: WorkflowTargetRef | null;
  management: RunManagement;
}

interface ManagementStepOptions {
  read: ReadValue;
  /** Ends the wait of the step. A change goes on without it. */
  signal: AbortSignal;
  onProgress: (progress: ActProgress) => void;
  /** Gets how a change ends that the step no longer waits for, because its run was stopped. */
  onLeft?: (change: Promise<AutomationCommandResult>) => void;
  /** Cleans up, which may go on when the webhook that started the run is gone. */
  atEnd?: boolean;
}

const failed = (message: string) => new TargetOperationError(message, 'failed');

/** Has web do the management steps of a run, and keeps what they do to the run itself. */
@Injectable()
export class ManagementStepsService {
  private readonly logger = new Logger(ManagementStepsService.name);

  constructor(
    @Inject(MANAGEMENT_GATEWAY) private readonly gateway: ManagementGateway,
    private readonly runs: AutomationRunsRepository,
    private readonly events: AutomationRunEventBus,
    @Inject(WORKFLOW_TARGETS) private readonly targets: WorkflowTargetsPort,
    private readonly claims: MachineClaims,
  ) {}

  async execute(
    step: ManagementStep,
    run: ManagementStepRun,
    { read, signal, onProgress, onLeft, atEnd }: ManagementStepOptions,
  ): Promise<AutomationCommandResult> {
    const action = managementAction(step.uses);
    if (!action) throw failed(`This release cannot do "${step.uses}".`);
    const { management } = run;
    const input = resolveManagementInput(action.fields, step.with, read);
    const objects = namedObjects(action.fields, step.with, input);
    const isOwn = objects.some((object) => isMachineOfRun(object, run));
    if (!action.reads) await this.assertFree(objects, run);
    if (action.losesData && management.origin.trigger === 'webhook')
      assertSeenByAuthor(objects, run, read);
    if (!atEnd) await management.assertGrant();
    signal.throwIfAborted();
    if (isOwn && action.heldMachine) management.held.remember();

    const request: ActRequest = {
      ownerUserId: run.ownerUserId,
      origin: management.origin,
      run: {
        id: run.id,
        workflowId: management.workflow.id,
        workflowName: management.workflow.name.slice(0, 200),
        stepId: step.id,
      },
      ...(run.target && { heldTarget: run.target }),
      uses: step.uses,
      with: input,
    };
    if (action.reads)
      return resultOf(
        action,
        await waitFor(
          this.gateway.act(request, { reads: true, signal, onProgress }),
          signal,
          (ms) =>
            new StepExpiredError(
              `The step took longer than ${seconds(ms)} and was ended.`,
              'failed',
            ),
        ),
      );
    const markUncertain = (error: unknown) => {
      if (
        error instanceof TargetOperationError &&
        error.outcome === 'uncertain'
      )
        management.markUncertain(step.id, { isOnOwnMachine: isOwn });
    };
    const change = management.follow(async (during) => {
      try {
        const done = await this.whileClaimed(action, objects, run, () =>
          this.gateway.act(request, {
            reads: false,
            signal: during,
            onProgress,
          }),
        );
        await this.keepDone(step, action, run, { done, input, isOwn, during });
        return done;
      } catch (error) {
        // What a create that failed still left behind has to be known too.
        if (error instanceof TargetOperationError && error.data)
          await this.keepCreated(step, action, run, { outputs: error.data });
        // Also when nobody waits for it: the run that started this one could come back to its step.
        markUncertain(error);
        throw error;
      }
    });
    try {
      const done = await waitFor(
        change,
        signal,
        (ms) =>
          new StepExpiredError(
            `The step took longer than ${seconds(ms)}. It may still be done, so Rebroid does not repeat it.`,
            'uncertain',
          ),
      );
      return resultOf(action, done);
    } catch (error) {
      markUncertain(error);
      if (signal.aborted && !(signal.reason instanceof StepTimeLimitError))
        onLeft?.(change.then((done) => resultOf(action, done)));
      throw error;
    }
  }

  /** Keeps other runs off a machine, other than that of the run, while the step deletes or replaces it. */
  private async whileClaimed(
    action: ManagementAction,
    objects: readonly NamedObject[],
    run: ManagementStepRun,
    act: () => Promise<ActDone>,
  ) {
    const targets = objects.flatMap((object) => {
      const target = targetOfRef(object.kind, object.ref);
      return target && !isMachineOfRun(object, run) ? [target] : [];
    });
    if (!action.heldMachine || targets.length === 0) return act();
    try {
      return await this.claims.during(
        targets.map(storedTargetColumns),
        { rootRunId: run.management.rootRunId, replaces: true },
        async () => {
          // A run can have started since the step began.
          await this.assertFree(objects, run);
          return act();
        },
      );
    } catch (error) {
      if (error instanceof MachineClaimedError) throw this.busy(targets[0]);
      throw error;
    }
  }

  /** Refuses to change a machine that another run is working on. */
  private async assertFree(
    objects: readonly NamedObject[],
    run: ManagementStepRun,
  ) {
    for (const object of objects) {
      const target = targetOfRef(object.kind, object.ref);
      if (!target || isMachineOfRun(object, run)) continue;
      const { targetHostId, targetDeviceId } = storedTargetColumns(target);
      const other = await this.runs.findActiveOn({
        targetHostId,
        targetDeviceId,
      });
      if (!other || other.id === run.id) continue;
      if (run.management.isWithin(other.id)) throw failed(usedByStarter);
      throw this.busy(target);
    }
  }

  private busy(target: WorkflowTargetRef) {
    return failed(
      this.targets.providerOf(target.kind).busyMessage ??
        deviceBusy(storedTargetColumns(target).targetDeviceId),
    );
  }

  /** Keeps what the step did to the run, whether or not the step still waits for it. */
  private async keepDone(
    step: ManagementStep,
    action: ManagementAction,
    run: ManagementStepRun,
    {
      done,
      input,
      isOwn,
      during,
    }: {
      done: ActDone;
      input: Record<string, unknown>;
      isOwn: boolean;
      during: AbortSignal;
    },
  ) {
    const { management } = run;
    await this.keepCreated(step, action, run, done);
    const creators = management.markDeleted((thing) => {
      const undo = thing.action.creates?.undo;
      if (undo?.uses !== step.uses) return false;
      const ref = readManagedRef(thing.kind, input[undo.field]);
      return ref !== null && isSameRef(thing.kind, thing.ref, ref);
    });
    for (const creator of creators) await this.store(run.ownerUserId, creator);
    if (!isOwn) return;
    if (action.heldMachine === 'ends') management.held.giveUp(step.id);
    if (action.heldMachine === 'again')
      await management.held.holdAgain(step.id, during);
  }

  /** Stores a new object before the step has its result, so that a crash between the two does not hide it. */
  private async keepCreated(
    step: ManagementStep,
    action: ManagementAction,
    run: ManagementStepRun,
    { outputs, created }: Pick<ActDone, 'outputs' | 'created'>,
  ) {
    if (!action.creates) return;
    const { output } = action.creates;
    const kind = action.outputs.find(({ key }) => key === output)?.kind;
    const ref = kind && (created ?? readManagedRef(kind, outputs[output]));
    if (!ref) return;
    run.management.addCreated({
      stepId: step.id,
      kind,
      ref,
      ...(step.keep && { keep: step.keep }),
      action,
      outputs: { ...outputs, [output]: ref },
      uncertainSteps: new Set(),
    });
    await this.store(run.ownerUserId, run.management);
  }

  private async store(ownerUserId: string, management: RunManagement) {
    const { runId } = management;
    try {
      await this.events.recordCreated(runId, ownerUserId, management.stored());
    } catch (error) {
      // The run still knows it and cleans it up. Only the run page does not.
      this.logger.warn(
        `Could not store what automation run ${runId} created: ${getErrorMessage(error)}`,
      );
    }
  }
}

const isMachineOfRun = (
  { kind, ref }: NamedObject,
  { target }: ManagementStepRun,
) => {
  const named = targetOfRef(kind, ref);
  return target !== null && named !== null && isSameTarget(named, target);
};

/** What a webhook delivers never decides which object is lost: only what its author wrote, or the run made, does. */
const assertSeenByAuthor = (
  objects: readonly NamedObject[],
  run: ManagementStepRun,
  read: ReadValue,
) => {
  const { management } = run;
  const isSeen = (object: NamedObject) =>
    (management.isMachineSeen && isMachineOfRun(object, run)) ||
    management.isCreatedHere(object.kind, object.ref) ||
    isWrittenObject(object, management.writtenLoops, read);
  if (!objects.every(isSeen))
    throw failed(
      'This step can lose data and a webhook started the run. Name its object in the step, or use one that the run created.',
    );
};

const seconds = (ms: number) => `${Math.round(ms / 1000)} seconds`;

/** Ends the wait when the signal aborts. The work goes on. */
const waitFor = <T>(
  work: Promise<T>,
  signal: AbortSignal,
  expired: (limitMs: number) => Error,
) =>
  new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      const reason = signal.reason as Error;
      reject(
        reason instanceof StepTimeLimitError
          ? expired(reason.timeoutMs)
          : reason,
      );
    };
    signal.addEventListener('abort', onAbort, { once: true });
    if (signal.aborted) onAbort();
    work
      .then(resolve, reject)
      .finally(() => signal.removeEventListener('abort', onAbort));
  });

const resultOf = (
  { creates }: ManagementAction,
  { outputs, text, created }: ActDone,
): AutomationCommandResult => ({
  summary: text,
  data: {
    ...outputs,
    ...(creates && created && { [creates.output]: created }),
  },
});
