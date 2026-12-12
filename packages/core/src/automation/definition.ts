export const AUTOMATION_API_VERSION = "rebroid.io/automation/v2" as const;
export const AUTOMATION_KIND = "AndroidAutomation" as const;

export type AutomationValueType =
  "string" | "number" | "boolean" | "array" | "object" | "unknown";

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
}

export type AutomationCommandOutput = AutomationCommandOutputMetadata;

export interface AutomationActionStep {
  id: string;
  uses: string;
  with: Record<string, unknown>;
}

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
      source: "stepOutput";
      stepId: string;
      outputKey: string;
    };

export type AutomationStepOutputRef = Extract<
  AutomationValueRef,
  { source: "stepOutput" }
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
  condition: AutomationConditionExpression;
  then: AutomationDefinitionStep[];
  else?: AutomationDefinitionStep[];
}

export interface AutomationSwitchStep {
  id: string;
  type: "switch";
  value: AutomationValueRef;
  cases: AutomationSwitchCase[];
  default?: AutomationDefinitionStep[];
}

export interface AutomationRepeatStep {
  id: string;
  type: "repeat";
  count?: number;
  while?: AutomationConditionExpression;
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
  target: string;
  maxJumps: number;
}

export const AUTOMATION_REF_MAX_JUMPS = 1000;

export type AutomationDefinitionStep =
  | AutomationActionStep
  | AutomationConditionStep
  | AutomationSwitchStep
  | AutomationRepeatStep
  | AutomationRefStep;

type StepTreeNode = {
  id: string;
  children: readonly (readonly StepTreeNode[])[];
};

/**
 * The step IDs each step may jump back to: earlier steps in its own list, and every enclosing block with the
 * steps before it. Works on any step tree, so editors can check a connection before writing it.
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
      for (const branch of step.children) visitList(branch, available);
    }
  };
  visitList(steps, new Set());
  return targets;
};

const definitionStepChildren = (
  step: AutomationDefinitionStep,
): AutomationDefinitionStep[][] => {
  if ("uses" in step || step.type === "ref") return [];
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
    children: definitionStepChildren(step).map(toStepTree),
  }));

export const visitAutomationSteps = (
  steps: readonly AutomationDefinitionStep[],
  visit: (step: AutomationDefinitionStep) => void,
): void => {
  for (const step of steps) {
    visit(step);
    if ("uses" in step || step.type === "ref") continue;
    if (step.type === "condition") {
      visitAutomationSteps(step.then, visit);
      if (step.else) visitAutomationSteps(step.else, visit);
    } else if (step.type === "switch") {
      for (const branch of step.cases)
        visitAutomationSteps(branch.steps, visit);
      if (step.default) visitAutomationSteps(step.default, visit);
    } else {
      visitAutomationSteps(step.steps, visit);
    }
  }
};

export interface WorkflowInputDeclaration {
  key: string;
  type: "text" | "secret";
  required?: boolean;
  default?: string;
}

export interface AutomationDefinition {
  apiVersion: typeof AUTOMATION_API_VERSION;
  kind: typeof AUTOMATION_KIND;
  metadata: AutomationDefinitionMetadata;
  spec: {
    inputs?: WorkflowInputDeclaration[];
    steps: AutomationDefinitionStep[];
  };
}
