import type {
  PreparedTarget,
  TargetGrant,
} from '../../workflow-targets/contracts/workflow-targets.port';
import type { RunValues } from '../condition/run-values';
import { AutomationRunTrigger } from '../entities/automation-run.entity';
import type { RunManagement } from '../management/run-management';
import type { AdmitAutomationTargetWork } from './automation-runner-options';
import type { ParentRun, StartChildRun } from './child-runs';

export interface AutomationExecutionState extends TargetGrant {
  assertSecretAccess?: () => Promise<void>;
  inputs?: Record<string, string>;
  secretInputs?: Set<string>;
  readonly target: PreparedTarget;
  runId: string;
  trigger: AutomationRunTrigger;
  targetProfileMode: string | null;
  targetProfileName: string | null;
  runValues: RunValues;
  readonly management: RunManagement;
  /** This run, for those that its steps start with `startChild`. */
  readonly asParent: ParentRun;
  readonly startChild: StartChildRun;
  outputsByStepId: Map<string, Record<string, unknown> | null>;
  /** Jumps each ref step has made in this run. */
  refJumps?: Map<string, number>;
}

export interface AutomationStepExecutionOptions {
  abortSignal: AbortSignal;
  parentStepId?: string | null;
  path: string;
  admitTargetWork: AdmitAutomationTargetWork;
  /**
   * Set for the steps that always run at the end. Each of them runs, whatever
   * happens to the others, and adds here what went wrong.
   */
  cleanUpFailures?: string[];
}

export interface AutomationStepExecutionResult {
  failed: boolean;
  stopped: boolean;
  /** A ref step jumped: the list holding this step ID resumes there; others unwind. */
  jumpTo?: string;
}
