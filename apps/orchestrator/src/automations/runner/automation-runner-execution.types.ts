import type {
  PreparedTarget,
  TargetGrant,
} from '../../workflow-targets/contracts/workflow-targets.port';
import type { RunValues } from '../condition/run-values';
import { AutomationRunTrigger } from '../entities/automation-run.entity';
import type { AdmitAutomationTargetWork } from './automation-runner-options';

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
  outputsByStepId: Map<string, Record<string, unknown> | null>;
  /** Jumps each ref step has made in this run. */
  refJumps?: Map<string, number>;
}

export interface AutomationStepExecutionOptions {
  abortSignal: AbortSignal;
  parentStepId?: string | null;
  path: string;
  admitTargetWork: AdmitAutomationTargetWork;
}

export interface AutomationStepExecutionResult {
  failed: boolean;
  stopped: boolean;
  /** A ref step jumped: the list holding this step ID resumes there; others unwind. */
  jumpTo?: string;
}
