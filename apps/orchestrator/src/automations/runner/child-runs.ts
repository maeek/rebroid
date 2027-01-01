import { deviceHostId } from '@rebroid/core/automation/stored-target';
import type { AutomationRun } from '../entities/automation-run.entity';
import type { RunManagement } from '../management/run-management';
import type { RunnableAutomation } from './automation-runnable';
import type { AutomationRunTargetOptions } from './automation-runner-options';

/** A run as the runs that its steps start know it. */
export interface ParentRun {
  run: AutomationRun;
  workflow: RunnableAutomation;
  /** For whom it runs and with which values. The runs it starts get no more rights than this. */
  options: AutomationRunTargetOptions;
  management: RunManagement;
  parent?: ParentRun;
}

/** What a run on one machine of a block takes over from the run with the block. */
export interface BlockRun {
  /** What its steps can read of the steps before the block. */
  outputs: ReadonlyMap<string, Record<string, unknown> | null>;
  /** Steps that may have been done to the same thing in the run on an earlier machine. */
  uncertain: Set<string>;
  /** The author of the workflow saw which machine this is, and not only who started it. */
  isMachineSeen: boolean;
}

export interface ChildRunRequest {
  stepId: string;
  workflow: RunnableAutomation;
  /** The machine, unless the workflow runs without one, and the values of the inputs. */
  options: AutomationRunTargetOptions;
  /** Left out for a run of another workflow. */
  block?: BlockRun;
  /** Cleans up, which may go on when the webhook that started the first run is gone. */
  atEnd: boolean;
  /** Cancels the run. It still does the steps that always run at its end. */
  signal: AbortSignal;
}

export interface ChildRunResult {
  /** Null when it could not start. */
  runId: string | null;
  /** `busy`: another run has the machine. */
  status: 'success' | 'failed' | 'canceled' | 'busy';
  error: string | null;
}

/** Starts a run for a step of `parent` and waits until nothing of it goes on. */
export type StartChildRun = (
  parent: ParentRun,
  request: ChildRunRequest,
) => Promise<ChildRunResult>;

/** The most runs that stand in each other, the first one included. */
export const maxRunDepth = 5;

/** The run and those that led to it, the nearest first. */
export const lineageOf = (run: ParentRun): ParentRun[] => [
  run,
  ...(run.parent ? lineageOf(run.parent) : []),
];

/** Whether one of the runs holds the machine that the options name. */
export const holdsMachineOf = (
  runs: readonly ParentRun[],
  { targetHostId = deviceHostId, targetDeviceId }: AutomationRunTargetOptions,
) =>
  runs.some(
    ({ run }) =>
      run.targetDeviceId === targetDeviceId &&
      (run.targetHostId ?? deviceHostId) === targetHostId,
  );
