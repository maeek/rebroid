import type { WorkflowMachineInput } from "./definition";
import {
  isWorkflowMachineType,
  type WorkflowMachineType,
} from "./machine-types";

type Document = Record<string, unknown>;

/** The `kind` a definition of each readable format carries. */
export const automationDefinitionKinds: Readonly<Record<number, string>> = {
  2: "AndroidAutomation",
  3: "Workflow",
};

/** Steps that format v3 calls differently. A map, because names come from outside. */
export const renamedSteps: ReadonlyMap<string, string> = new Map([
  ["android.wait", "flow.wait"],
  ["android.tapNormalized", "screen.tap"],
  ["android.swipeNormalized", "screen.swipe"],
  ["android.inputText", "screen.typeText"],
  ["android.screenshot", "screen.capture"],
  ["artifact.saveScreenshot", "screen.capture"],
  ["android.getClipboard", "clipboard.read"],
  ["android.setClipboard", "clipboard.write"],
  ["container.network.allowCidr", "android.network.allowCidr"],
  ["container.network.removeAllowedCidr", "android.network.removeAllowedCidr"],
  ["container.network.clearAllowedCidrs", "android.network.clearAllowedCidrs"],
  ["container.network.setRestrictions", "android.network.setRestrictions"],
  ["container.network.resetPolicy", "android.network.resetPolicy"],
  ["container.network.setEgressGateway", "android.network.setEgressGateway"],
  ["assert.textExists", "android.assertTextExists"],
  ["assert.textMissing", "android.assertTextMissing"],
]);

/** The name of a step today, for one that an older Rebroid wrote. */
export const currentStepName = (uses: string) => renamedSteps.get(uses) ?? uses;

/** The number in a definition's apiVersion, such as 2 for rebroid.io/automation/v2. */
export const automationDefinitionFormat = (
  apiVersion: unknown,
): number | null => {
  const match =
    typeof apiVersion === "string"
      ? /^rebroid\.io\/automation\/v([1-9]\d*)$/.exec(apiVersion)
      : null;
  return match ? Number(match[1]) : null;
};

/** The id of a step that has none, from its name and its place in its own list. */
export const stableStepId = (base: string, index: number) =>
  `${base.replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "") || "step"}-${index + 1}`;

const isRecord = (value: unknown): value is Document =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const controlStepTypes = [
  "condition",
  "switch",
  "repeat",
  "ref",
  "machines",
  "always",
] as const;

export const isControlStepType = (
  value: unknown,
): value is (typeof controlStepTypes)[number] =>
  controlStepTypes.some((type) => type === value);

const upgradeCapabilities = (input: Document) => {
  const capabilities: unknown = input.capabilities;
  if (
    !Array.isArray(capabilities) ||
    !capabilities.every((uses) => typeof uses === "string")
  )
    return input;
  const renamed = capabilities.map((uses) => currentStepName(uses.trim()));
  return { ...input, capabilities: [...new Set(renamed)] };
};

/**
 * The lists upgraded so far. An alias in YAML can repeat a list or put it inside
 * itself, so each is upgraded once and the result keeps the shape of the source.
 */
interface UpgradedLists {
  steps: Map<unknown[], unknown[]>;
  cases: Map<unknown[], unknown[]>;
}

const upgradeList = (
  list: unknown,
  upgraded: Map<unknown[], unknown[]>,
  upgradeItem: (item: unknown, index: number) => unknown,
): unknown => {
  if (!Array.isArray(list)) return list;
  const source: unknown[] = list;
  const known = upgraded.get(source);
  if (known) return known;
  const result: unknown[] = [];
  upgraded.set(source, result);
  source.forEach((item, index) => result.push(upgradeItem(item, index)));
  return result;
};

const upgradeSteps = (steps: unknown, lists: UpgradedLists): unknown =>
  upgradeList(steps, lists.steps, (step, index) =>
    upgradeStep(step, index, lists),
  );

/** A branch: a case of a switch, or what an outcome runs. */
const upgradeBranch = (branch: unknown, lists: UpgradedLists) =>
  isRecord(branch) && Object.hasOwn(branch, "steps")
    ? { ...branch, steps: upgradeSteps(branch.steps, lists) }
    : branch;

const upgradeCases = (cases: unknown, lists: UpgradedLists) =>
  upgradeList(cases, lists.cases, (branch) => upgradeBranch(branch, lists));

const upgradeOutcome = (outcome: unknown, lists: UpgradedLists) =>
  Array.isArray(outcome)
    ? upgradeSteps(outcome, lists)
    : upgradeBranch(outcome, lists);

const nestedUpgrades: Readonly<
  Record<string, (value: unknown, lists: UpgradedLists) => unknown>
> = {
  then: upgradeSteps,
  else: upgradeSteps,
  default: upgradeSteps,
  steps: upgradeSteps,
  cases: upgradeCases,
  onSuccess: upgradeOutcome,
  onFailure: upgradeOutcome,
  onTimeout: upgradeOutcome,
};

const upgradeStep = (
  raw: unknown,
  index: number,
  lists: UpgradedLists,
): unknown => {
  if (!isRecord(raw)) return raw;
  const control = isControlStepType(raw.type);
  const step: Document = { ...raw };
  // The id comes from the old name, which other steps may refer to.
  if (typeof raw.id !== "string" || !raw.id.trim()) {
    const base = control ? raw.type : raw.uses;
    step.id = stableStepId(typeof base === "string" ? base : "step", index);
  }
  if (!control && typeof raw.uses === "string") {
    step.uses = currentStepName(raw.uses.trim());
    if (step.uses === "ai.run" && isRecord(raw.with))
      step.with = upgradeCapabilities(raw.with);
  }
  for (const [key, upgrade] of Object.entries(nestedUpgrades))
    if (Object.hasOwn(raw, key)) step[key] = upgrade(raw[key], lists);
  return step;
};

/** A machine input for a workflow that has none, with a key that no other input uses. */
export const newMachineInput = (
  type: WorkflowMachineType,
  usedKeys: ReadonlySet<unknown> = new Set(),
): WorkflowMachineInput => {
  let key = "machine";
  for (let suffix = 2; usedKeys.has(key); suffix += 1)
    key = `machine_${suffix}`;
  return { key, type, required: true };
};

const upgradeInputs = (inputs: unknown, type: WorkflowMachineType): unknown => {
  const declared: unknown = inputs === undefined ? [] : inputs;
  if (!Array.isArray(declared)) return declared;
  const entries = declared.filter(isRecord);
  if (entries.some((entry) => isWorkflowMachineType(entry.type)))
    return declared;
  const usedKeys = new Set(entries.map((entry) => entry.key));
  return [newMachineInput(type, usedKeys), ...(declared as unknown[])];
};

/**
 * Only databases of a development build hold power steps in format v2: no
 * release could save one. Remove this after the release of format v3.
 */
const hasPowerStep = (
  value: unknown,
  seen: Set<unknown> = new Set(),
): boolean => {
  if (typeof value !== "object" || value === null || seen.has(value))
    return false;
  seen.add(value);
  if (Array.isArray(value))
    return value.some((entry) => hasPowerStep(entry, seen));
  if (!isRecord(value)) return false;
  if (typeof value.uses === "string" && value.uses.startsWith("machine."))
    return true;
  return Object.keys(nestedUpgrades).some((key) =>
    hasPowerStep(value[key], seen),
  );
};

export const upgradeDefinitionV2 = (raw: Document): Document => {
  const envelope = {
    ...raw,
    apiVersion: "rebroid.io/automation/v3",
    kind: automationDefinitionKinds[3],
  };
  if (!isRecord(raw.spec)) return envelope;
  const { inputs, steps: rawSteps, ...spec } = raw.spec;
  const steps = upgradeSteps(rawSteps, {
    steps: new Map(),
    cases: new Map(),
  });
  const type = hasPowerStep(steps) ? "virtual-machine" : "android";
  return {
    ...envelope,
    spec: { ...spec, inputs: upgradeInputs(inputs, type), steps },
  };
};

/** Upgrades v2. Returns anything else as it came, so the caller still refuses it. */
export const upgradeAutomationDefinition = (raw: unknown): unknown =>
  isRecord(raw) && automationDefinitionFormat(raw.apiVersion) === 2
    ? upgradeDefinitionV2(raw)
    : raw;
