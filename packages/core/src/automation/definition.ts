import type { WorkflowMachineType } from "./machine-types";
import type { ManagedKind, ManagedRef } from "./management/action";

export const AUTOMATION_API_VERSION = "rebroid.io/automation/v3" as const;
export const AUTOMATION_KIND = "Workflow" as const;

/** `resource` names an object, such as a machine or a backup, as a `ManagedRef`. */
export type AutomationValueType =
  "string" | "number" | "boolean" | "array" | "object" | "resource" | "unknown";

export interface AutomationTag {
  name: string;
  color: string;
}

export const DEFAULT_AUTOMATION_TAG_COLOR = "#64748b" as const;

export interface AutomationDefinitionMetadata {
  name: string;
  description?: string;
  tags?: AutomationTag[];
}

export interface AutomationCommandOutputMetadata {
  key: string;
  label: string;
  type: AutomationValueType;
  description: string;
  example?: unknown;
  /** What a `resource` is, or what each entry of a list names. */
  kind?: ManagedKind;
  /** What the entries of a list are: plain values, or objects with these outputs. */
  item?:
    | "string"
    | "number"
    | "boolean"
    | readonly AutomationCommandOutputMetadata[];
}

export type AutomationCommandOutput = AutomationCommandOutputMetadata;

/** What happens after an action step ends a certain way. */
export type AutomationStepOutcomeAction = "continue" | "stop" | "fail";

/**
 * A step outcome either continues to the next step, stops the run successfully, fails it, or runs a branch of
 * steps. When the branch finishes, the run continues with the step after the action.
 */
export type AutomationStepOutcome =
  AutomationStepOutcomeAction | { steps: AutomationDefinitionStep[] };

export const AUTOMATION_STEP_OUTCOMES = [
  "onSuccess",
  "onFailure",
  "onTimeout",
] as const;

export type AutomationStepOutcomeKey =
  (typeof AUTOMATION_STEP_OUTCOMES)[number];

export const AUTOMATION_STEP_TIMEOUT_MIN_MS = 100;
export const AUTOMATION_STEP_TIMEOUT_MAX_MS = 3_600_000;

export interface AutomationActionStep {
  id: string;
  /** What people call the step. */
  name?: string;
  /** Somebody decided that what the step creates stays after the run. Only the editor asks. */
  keep?: true;
  uses: string;
  with: Record<string, unknown>;
  /** Ends the step as timed out after this many milliseconds. */
  timeoutMs?: number;
  /** Defaults to continue. */
  onSuccess?: AutomationStepOutcome;
  /** Defaults to fail. */
  onFailure?: AutomationStepOutcome;
  /** Defaults to the failure outcome. */
  onTimeout?: AutomationStepOutcome;
}

export const outcomeBranchSteps = (
  outcome: AutomationStepOutcome | undefined,
): AutomationDefinitionStep[] | undefined =>
  outcome !== undefined && typeof outcome === "object"
    ? outcome.steps
    : undefined;

/** The outcome that applies to how the step ended. A timeout without its own outcome uses the failure outcome. */
export const resolveStepOutcome = (
  step: Pick<AutomationActionStep, AutomationStepOutcomeKey>,
  ended: "success" | "failure" | "timeout",
): AutomationStepOutcome => {
  if (ended === "success") return step.onSuccess ?? "continue";
  if (ended === "timeout") return step.onTimeout ?? step.onFailure ?? "fail";
  return step.onFailure ?? "fail";
};

const actionOutcomeBranches = (step: AutomationActionStep) =>
  AUTOMATION_STEP_OUTCOMES.map((key) => outcomeBranchSteps(step[key])).filter(
    (branch): branch is AutomationDefinitionStep[] => branch !== undefined,
  );

export type AutomationConditionOperator =
  | "equals"
  | "notEquals"
  | "contains"
  | "doesNotContain"
  | "exists"
  | "doesNotExist"
  | "isEmpty"
  | "isNotEmpty"
  | "isTrue"
  | "isFalse"
  | "greaterThan"
  | "greaterThanOrEqual"
  | "lessThan"
  | "lessThanOrEqual"
  | "matches"
  | "lengthEquals"
  | "lengthGreaterThan"
  | "lengthLessThan";

export type AutomationValueRef =
  | {
      source: "literal";
      value?: unknown;
    }
  | {
      source: "runContext";
      key: string;
    }
  | {
      source: "input";
      key: string;
    }
  | {
      source: "stepOutput";
      stepId: string;
      outputKey: string;
    };

export type AutomationStepOutputRef = Extract<
  AutomationValueRef,
  { source: "stepOutput" }
>;

/** What `$ref` puts into a field of a step. */
export type AutomationFieldRef = Extract<
  AutomationValueRef,
  { source: "stepOutput" | "runContext" }
>;

export const forkAutomationStepScope = <T>(
  scope: ReadonlyMap<string, T>,
  parent?: { id: string; kind: string; outputs: T },
) => {
  const branch = new Map(scope);
  if (parent?.id && (parent.kind === "condition" || parent.kind === "switch")) {
    branch.set(parent.id, parent.outputs);
  }
  return branch;
};

export interface AutomationConditionRule {
  value: AutomationValueRef;
  operator: AutomationConditionOperator;
  compare?: AutomationValueRef;
}

export interface AutomationConditionExpression {
  groups: { conditions: AutomationConditionRule[] }[];
}

export interface AutomationSwitchCase {
  value: unknown;
  steps: AutomationDefinitionStep[];
}

export interface AutomationConditionStep {
  id: string;
  type: "condition";
  name?: string;
  condition: AutomationConditionExpression;
  then: AutomationDefinitionStep[];
  else?: AutomationDefinitionStep[];
}

export interface AutomationSwitchStep {
  id: string;
  type: "switch";
  name?: string;
  value: AutomationValueRef;
  cases: AutomationSwitchCase[];
  default?: AutomationDefinitionStep[];
}

/**
 * Goes through a list. First `where` chooses entries, then `skip` leaves out the first of those and `limit` the rest.
 * A condition names a field of an entry, or `item` when the entries are plain values.
 */
export interface AutomationForEach {
  items: AutomationValueRef | unknown[];
  where?: {
    key: string;
    operator: AutomationConditionOperator;
    value?: unknown;
  }[];
  skip?: number;
  limit?: number;
}

/** Has one of `count`, `while` and `forEach`. */
export interface AutomationRepeatStep {
  id: string;
  type: "repeat";
  name?: string;
  count?: number;
  while?: AutomationConditionExpression;
  forEach?: AutomationForEach;
  maxIterations: number;
  steps: AutomationDefinitionStep[];
}

/**
 * Jumps back to an earlier step, which makes a loop. The target is a step before this one in its own list, or an
 * enclosing block or a step before it. After maxJumps jumps in a run, the step falls through to the next step.
 */
export interface AutomationRefStep {
  id: string;
  type: "ref";
  name?: string;
  target: string;
  maxJumps: number;
}

export const AUTOMATION_REF_MAX_JUMPS = 1000;

/** Runs its steps on each of these machines, one machine after another. */
export interface AutomationMachinesStep {
  id: string;
  type: "machines";
  name?: string;
  machineType: WorkflowMachineType;
  on: AutomationValueRef | ManagedRef[];
  /** For Android devices only. Other machines are started by a step. */
  startIfNeeded?: boolean;
  /** Defaults to fail. */
  whenBusy?: "fail" | "skip";
  /** Defaults to finish: the other machines still get their turn, then the step fails. */
  onMachineFailure?: "finish" | "stop" | "ignore";
  steps: AutomationDefinitionStep[];
}

/** The last step of a workflow, or of a machines block. It also runs after a failure and after a cancellation. */
export interface AutomationAlwaysStep {
  id: string;
  type: "always";
  name?: string;
  steps: AutomationDefinitionStep[];
}

export type AutomationDefinitionStep =
  | AutomationActionStep
  | AutomationConditionStep
  | AutomationSwitchStep
  | AutomationRepeatStep
  | AutomationRefStep
  | AutomationMachinesStep
  | AutomationAlwaysStep;

type StepTreeNode = {
  id: string;
  /** No step inside jumps out of it. */
  closed?: boolean;
  children: readonly (readonly StepTreeNode[])[];
};

/**
 * The step IDs each step may jump back to: earlier steps in its own list, and every enclosing block with the
 * steps before it, up to a closed one. Works on any step tree, so editors can check a connection before writing it.
 */
export const automationJumpTargets = (
  steps: readonly StepTreeNode[],
): Map<string, Set<string>> => {
  const targets = new Map<string, Set<string>>();
  const visitList = (
    list: readonly StepTreeNode[],
    inherited: ReadonlySet<string>,
  ) => {
    const available = new Set(inherited);
    for (const step of list) {
      targets.set(step.id, new Set(available));
      available.add(step.id);
      const reachable = step.closed ? new Set<string>() : available;
      for (const branch of step.children) visitList(branch, reachable);
    }
  };
  visitList(steps, new Set());
  return targets;
};

const definitionStepChildren = (
  step: AutomationDefinitionStep,
): AutomationDefinitionStep[][] => {
  if ("uses" in step) return actionOutcomeBranches(step);
  if (step.type === "ref") return [];
  if (step.type === "condition") return [step.then, step.else ?? []];
  if (step.type === "switch")
    return [...step.cases.map((item) => item.steps), step.default ?? []];
  return [step.steps];
};

export const toStepTree = (
  steps: readonly AutomationDefinitionStep[],
): StepTreeNode[] =>
  steps.map((step) => ({
    id: step.id,
    closed:
      !("uses" in step) && (step.type === "machines" || step.type === "always"),
    children: definitionStepChildren(step).map(toStepTree),
  }));

/** Visits every step. Steps of a machines block come with that block, because they run on its machines. */
export const visitAutomationSteps = (
  steps: readonly AutomationDefinitionStep[],
  visit: (
    step: AutomationDefinitionStep,
    block: AutomationMachinesStep | undefined,
  ) => void,
  block?: AutomationMachinesStep,
): void => {
  for (const step of steps) {
    visit(step, block);
    const inside = !("uses" in step) && step.type === "machines" ? step : block;
    for (const branch of definitionStepChildren(step))
      visitAutomationSteps(branch, visit, inside);
  }
};

/**
 * True for a step that uses the platform's AI providers: the AI step, or a
 * vision step that names a provider or model. The names can also be bindings
 * whose value is known only while the workflow runs.
 */
export const stepUsesAi = (step: AutomationDefinitionStep): boolean =>
  "uses" in step &&
  (step.uses === "ai.run" ||
    Boolean(step.with.visionProviderId) ||
    Boolean(step.with.visionModelId));

/** A text or a secret that a run, a schedule, a webhook listener or a shortcut fills in. */
export interface WorkflowValueInput {
  key: string;
  type: "text" | "secret";
  required?: boolean;
  default?: string;
}

/** What the workflow runs on. The machine is picked for each run and is never a value. */
export interface WorkflowMachineInput {
  key: string;
  type: WorkflowMachineType;
  required: true;
}

/** An object that is picked when the workflow starts. Its value is a `ManagedRef` as JSON text. */
export interface WorkflowResourceInput {
  key: string;
  type: "resource";
  kind: ManagedKind;
  required?: boolean;
}

export type WorkflowInputDeclaration =
  WorkflowValueInput | WorkflowMachineInput | WorkflowResourceInput;

export interface AutomationDefinition {
  apiVersion: typeof AUTOMATION_API_VERSION;
  kind: typeof AUTOMATION_KIND;
  metadata: AutomationDefinitionMetadata;
  spec: {
    inputs?: WorkflowInputDeclaration[];
    steps: AutomationDefinitionStep[];
  };
}
