import type {
  AutomationCommandOutputMetadata,
  AutomationConditionOperator,
  AutomationValueType,
} from "./definition";

export const conditionOperators: AutomationConditionOperator[] = [
  "equals",
  "notEquals",
  "contains",
  "doesNotContain",
  "exists",
  "doesNotExist",
  "isEmpty",
  "isNotEmpty",
  "isTrue",
  "isFalse",
  "greaterThan",
  "greaterThanOrEqual",
  "lessThan",
  "lessThanOrEqual",
  "matches",
  "lengthEquals",
  "lengthGreaterThan",
  "lengthLessThan",
];

export const unaryOperators = new Set<AutomationConditionOperator>([
  "exists",
  "doesNotExist",
  "isEmpty",
  "isNotEmpty",
  "isTrue",
  "isFalse",
]);

export const operatorLabels: Record<AutomationConditionOperator, string> = {
  equals: "equals",
  notEquals: "does not equal",
  contains: "contains",
  doesNotContain: "does not contain",
  exists: "exists",
  doesNotExist: "does not exist",
  isEmpty: "is empty",
  isNotEmpty: "is not empty",
  isTrue: "is true",
  isFalse: "is false",
  greaterThan: "is greater than",
  greaterThanOrEqual: "is greater than or equal to",
  lessThan: "is less than",
  lessThanOrEqual: "is less than or equal to",
  matches: "matches regex",
  lengthEquals: "length equals",
  lengthGreaterThan: "length is greater than",
  lengthLessThan: "length is less than",
};

export const operatorsForType = (
  type: AutomationValueType,
): AutomationConditionOperator[] => {
  if (type === "boolean") {
    return ["isTrue", "isFalse", "exists", "doesNotExist"];
  }
  if (type === "number") {
    return [
      "equals",
      "notEquals",
      "greaterThan",
      "greaterThanOrEqual",
      "lessThan",
      "lessThanOrEqual",
      "exists",
    ];
  }
  if (type === "array") {
    return [
      "isEmpty",
      "isNotEmpty",
      "contains",
      "lengthEquals",
      "lengthGreaterThan",
      "lengthLessThan",
      "exists",
    ];
  }
  if (type === "string") {
    return [
      "exists",
      "doesNotExist",
      "isEmpty",
      "isNotEmpty",
      "equals",
      "notEquals",
      "contains",
      "doesNotContain",
      "matches",
    ];
  }
  return ["exists", "doesNotExist", "equals", "notEquals"];
};

export const runContextOutputs: AutomationCommandOutputMetadata[] = [
  {
    key: "runId",
    label: "Run ID",
    type: "string",
    description: "Current automation run identifier.",
  },
  {
    key: "trigger",
    label: "Trigger",
    type: "string",
    description: "How the automation run started.",
  },
  {
    key: "run.date",
    label: "Run date",
    type: "string",
    description:
      "Day the run started, such as 2027-01-31, by the clock that schedules use.",
  },
  {
    key: "run.time",
    label: "Run time",
    type: "string",
    description:
      "Time the run started, such as 03:00, by the clock that schedules use.",
  },
  {
    key: "targetDeviceId",
    label: "Target device ID",
    type: "string",
    description: "Device selected for this run.",
  },
  {
    key: "targetProfileMode",
    label: "Target profile mode",
    type: "string",
    description: "Profile mode selected for this run.",
  },
  {
    key: "targetProfileName",
    label: "Target profile name",
    type: "string",
    description: "Profile name selected for this run.",
  },
  {
    key: "target.id",
    label: "Machine ID",
    type: "string",
    description: "ID of the machine this run works on.",
  },
  {
    key: "target.name",
    label: "Machine name",
    type: "string",
    description: "Name of the machine this run works on.",
  },
  {
    key: "target.kind",
    label: "Machine kind",
    type: "string",
    description: "device, virtual-machine or container.",
  },
  {
    key: "device.id",
    label: "Device ID",
    type: "string",
    description: "Current device identifier.",
  },
  {
    key: "device.kind",
    label: "Device kind",
    type: "string",
    description: "Managed or external.",
  },
  {
    key: "device.status",
    label: "Device status",
    type: "string",
    description: "Current runtime status of a managed device.",
  },
  {
    key: "device.profileName",
    label: "Active profile name",
    type: "string",
    description: "Active profile name on a managed device.",
  },
  {
    key: "device.profileMode",
    label: "Active profile mode",
    type: "string",
    description: "Active profile mode on a managed device.",
  },
];

/** The machine itself, for a field that names one. */
export const runTargetOutput: AutomationCommandOutputMetadata = {
  key: "target",
  label: "This machine",
  type: "resource",
  description: "The machine this run works on.",
};

/** How the run went. Only the steps that always run at the end can read these. */
export const runEndOutputs: AutomationCommandOutputMetadata[] = [
  {
    key: "run.failed",
    label: "Run failed",
    type: "boolean",
    description: "Whether a step failed the run.",
  },
  {
    key: "run.outcome",
    label: "Run outcome",
    type: "string",
    description: "success, failed or canceled.",
  },
  {
    key: "run.error",
    label: "Run error",
    type: "string",
    description: "Why the run failed.",
  },
  {
    key: "run.leftBehind",
    label: "Left behind",
    type: "string",
    description: "Names what the run created and did not delete.",
  },
];

/** What a run knows about itself under a key. Undefined for a key that no run has. */
export const runContextOutput = (key: string) =>
  [...runContextOutputs, runTargetOutput, ...runEndOutputs].find(
    (output) => output.key === key,
  );

/** Whether only a run on a machine has the value. */
export const isMachineContextKey = (key: string) =>
  key.startsWith("target") || key.startsWith("device.");

/** Offered by earlier versions, but a run never had a value for them. */
export const retiredRunContextKeys = ["device.packageName"];

/** Whether a workflow may refer to the key. Saved workflows keep their retired keys. */
export const isRunContextKey = (key: string) =>
  runContextOutput(key) !== undefined || retiredRunContextKeys.includes(key);

export const controlStepOutputs: Record<
  string,
  AutomationCommandOutputMetadata[]
> = {
  "flow.condition": [
    {
      key: "summary",
      label: "Summary",
      type: "string",
      description: "Human-readable condition result.",
    },
    {
      key: "matched",
      label: "Matched",
      type: "boolean",
      description: "Whether the condition matched.",
    },
    {
      key: "branch",
      label: "Branch",
      type: "string",
      description: "Selected branch name.",
    },
  ],
  "flow.switch": [
    {
      key: "summary",
      label: "Summary",
      type: "string",
      description: "Human-readable switch result.",
    },
    {
      key: "value",
      label: "Selected value",
      type: "unknown",
      description: "Value used to select the switch branch.",
    },
    {
      key: "matchedCaseIndex",
      label: "Matched case index",
      type: "number",
      description: "Zero-based matched case index, or empty for default.",
    },
    {
      key: "branch",
      label: "Branch",
      type: "string",
      description: "Selected branch name.",
    },
  ],
  "flow.repeat": [
    {
      key: "summary",
      label: "Summary",
      type: "string",
      description: "Human-readable repeat result.",
    },
    {
      key: "iterations",
      label: "Iterations",
      type: "number",
      description: "Number of completed loop iterations.",
    },
    {
      key: "mode",
      label: "Mode",
      type: "string",
      description: "Repeat mode.",
    },
    {
      key: "maxIterations",
      label: "Max iterations",
      type: "number",
      description: "Configured repeat iteration limit.",
    },
  ],
  "flow.machines": [
    {
      key: "summary",
      label: "Summary",
      type: "string",
      description: "Human-readable result of all machines.",
    },
    {
      key: "succeeded",
      label: "Succeeded",
      type: "number",
      description: "Number of machines on which the steps succeeded.",
    },
    {
      key: "failed",
      label: "Failed",
      type: "number",
      description: "Number of machines on which the steps failed.",
    },
    {
      key: "skipped",
      label: "Skipped",
      type: "number",
      description: "Number of machines left out because they were in use.",
    },
    {
      key: "failedNames",
      label: "Failed machines",
      type: "string",
      description: "Names of the machines on which the steps failed.",
    },
  ],
  "flow.ref": [
    {
      key: "summary",
      label: "Summary",
      type: "string",
      description: "Human-readable jump result.",
    },
    {
      key: "jumped",
      label: "Jumped",
      type: "boolean",
      description: "Whether the step jumped back to its target.",
    },
    {
      key: "jumps",
      label: "Jumps",
      type: "number",
      description: "Jumps this step has made in the run.",
    },
  ],
};

/** What the steps inside a For each can read of it, from what is known about its list. */
export const forEachOutputs = ({
  kind,
  item,
}: Pick<
  AutomationCommandOutputMetadata,
  "kind" | "item"
>): AutomationCommandOutputMetadata[] => {
  const fields = Array.isArray(item) ? item : [];
  return [
    {
      key: "item",
      label: "Current entry",
      type: entryTypeOf({ kind, item }),
      description: "Entry of the list that this round is about.",
      ...(kind && { kind }),
    },
    {
      key: "index",
      label: "Round",
      type: "number",
      description: "Number of this round, which starts at 0.",
    },
    ...fields.map((field) => ({ ...field, key: `item.${field.key}` })),
  ];
};

const entryTypeOf = ({
  kind,
  item,
}: Pick<
  AutomationCommandOutputMetadata,
  "kind" | "item"
>): AutomationValueType => {
  if (kind) return "resource";
  if (typeof item === "string") return item;
  return item ? "object" : "unknown";
};
