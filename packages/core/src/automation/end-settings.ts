import {
  visitAutomationSteps,
  type AutomationActionStep,
  type AutomationAlwaysStep,
  type AutomationConditionExpression,
  type AutomationConditionStep,
  type AutomationDefinition,
  type AutomationDefinitionStep,
} from "./definition";
import type {
  ManagedRef,
  ManagementAction,
  ManagementStepName,
} from "./management/action";
import { fieldText, hasActionInputBinding } from "./command-registry";
import { managementAction } from "./management/find-action";

/**
 * Settings of the editor that are ordinary steps in the block that always runs. A step that somebody changed into
 * something else is `custom`: these functions leave it as it is.
 */

/** What happens to what a step created. Null when nobody has decided. */
export type AfterRun =
  "delete" | "delete-if-succeeded" | "keep" | "custom" | null;

export interface TellMe {
  when: "never" | "failed" | "always" | "custom";
  destination?: ManagedRef;
  /** Takes values like every text. Left out, the message stays or gets a plain English one. */
  text?: string;
}

const sendMessage: ManagementStepName = "rebroid.notification.send";

const defaultTexts = {
  failed: "The workflow failed: {run.error}",
  always: "The workflow ended: {run.outcome}",
} as const;

const whenSucceeded: AutomationConditionExpression = {
  groups: [
    {
      conditions: [
        {
          value: { source: "runContext", key: "run.outcome" },
          operator: "equals",
          compare: { source: "literal", value: "success" },
        },
      ],
    },
  ],
};

const whenFailed: AutomationConditionExpression = {
  groups: [
    {
      conditions: [
        {
          value: { source: "runContext", key: "run.failed" },
          operator: "isTrue",
        },
      ],
    },
  ],
};

type Undo = NonNullable<NonNullable<ManagementAction["creates"]>["undo"]>;
type Steps = AutomationDefinitionStep[];

const isAction = (
  step: AutomationDefinitionStep | undefined,
): step is AutomationActionStep => step !== undefined && "uses" in step;

/** Compares plain data, whatever the order of its fields. */
const sameValue = (left: unknown, right: unknown): boolean => {
  if (typeof left !== "object" || typeof right !== "object")
    return Object.is(left, right);
  if (left === null || right === null) return left === right;
  const entries = Object.entries(left);
  return (
    Array.isArray(left) === Array.isArray(right) &&
    entries.length === Object.keys(right).length &&
    entries.every(
      ([key, value]) =>
        Object.hasOwn(right, key) &&
        sameValue(value, (right as Record<string, unknown>)[key]),
    )
  );
};

const endOf = (steps: Steps): AutomationAlwaysStep | undefined => {
  const last = steps.at(-1);
  return last && !isAction(last) && last.type === "always" ? last : undefined;
};

/** The one step that a condition of this form runs. */
const onlyStepWhen = (
  step: AutomationDefinitionStep,
  expression: AutomationConditionExpression,
) =>
  !isAction(step) &&
  step.type === "condition" &&
  !step.else &&
  step.then.length === 1 &&
  sameValue(step.condition, expression)
    ? step.then[0]
    : undefined;

/** The step itself, or the one that it runs under this condition. */
const actionIn = (
  step: AutomationDefinitionStep,
  expression: AutomationConditionExpression,
) => (isAction(step) ? step : onlyStepWhen(step, expression));

interface Created {
  step: AutomationActionStep;
  undo: Undo | null;
  output: string;
  /** The list that ends with the clean-up: of the workflow, or of the machines block that the step is in. */
  steps: Steps;
}

/** What the steps of a workflow create, in their order. */
const createdIn = ({ spec }: AutomationDefinition) => {
  const created: Created[] = [];
  visitAutomationSteps(spec.steps, (step, block) => {
    const creates = isAction(step) && managementAction(step.uses)?.creates;
    if (creates) {
      const { undo, output } = creates;
      created.push({ step, undo, output, steps: (block ?? spec).steps });
    }
  });
  return created;
};

const undoneBy = ({ step, undo, output }: Created) =>
  undo && {
    ...undo.with,
    [undo.field]: {
      $ref: { source: "stepOutput", stepId: step.id, outputKey: output },
    },
  };

const removes = (created: Created, step: AutomationDefinitionStep) =>
  isAction(step) &&
  step.uses === created.undo?.uses &&
  sameValue(
    step.with[created.undo.field],
    undoneBy(created)?.[created.undo.field],
  );

/** What one step at the end does with what was created, when it is a step that the setting writes. */
const settingOf = (
  created: Created,
  step: AutomationDefinitionStep,
): "delete" | "delete-if-succeeded" | undefined => {
  const isWritten = (candidate: AutomationDefinitionStep | undefined) =>
    isAction(candidate) &&
    removes(created, candidate) &&
    !candidate.onSuccess &&
    !candidate.onFailure &&
    !candidate.onTimeout &&
    sameValue(candidate.with, undoneBy(created));
  if (isWritten(step)) return "delete";
  return isWritten(onlyStepWhen(step, whenSucceeded))
    ? "delete-if-succeeded"
    : undefined;
};

export const afterRunOf = (
  definition: AutomationDefinition,
  createStepId: string,
): AfterRun => {
  const created = createdIn(definition).find(
    ({ step }) => step.id === createStepId,
  );
  if (!created) return null;
  let removals = 0;
  visitAutomationSteps(created.steps, (step) => {
    if (removes(created, step)) removals += 1;
  });
  if (removals === 0) return created.step.keep ? "keep" : null;
  const settings = (endOf(created.steps)?.steps ?? []).flatMap(
    (step) => settingOf(created, step) ?? [],
  );
  return removals === 1 && settings.length === 1 ? settings[0] : "custom";
};

const freeId = (definition: AutomationDefinition, wanted: string) => {
  const used = new Set<string>();
  visitAutomationSteps(definition.spec.steps, ({ id }) => used.add(id));
  const base = wanted.slice(0, 110);
  let id = base;
  for (let suffix = 2; used.has(id); suffix += 1) id = `${base}-${suffix}`;
  return id;
};

/** Edits the steps at the end of a list, which loses the block when none are left. */
const editEnd = (
  definition: AutomationDefinition,
  steps: Steps,
  edit: (end: Steps) => Steps,
) => {
  const end = endOf(steps);
  const edited = edit(end?.steps ?? []);
  if (end) steps.pop();
  if (edited.length > 0)
    steps.push({
      ...(end ?? { id: freeId(definition, "end"), type: "always" }),
      steps: edited,
    });
};

/** Takes steps out of the definition itself, so that new ones can have their ids. */
const removeFrom = (
  steps: Steps,
  matches: (step: AutomationDefinitionStep) => unknown,
) => {
  steps.splice(0, steps.length, ...steps.filter((step) => !matches(step)));
  return steps;
};

const messageOf = (step: AutomationDefinitionStep) => {
  const isMessage = (
    candidate: AutomationDefinitionStep | undefined,
  ): candidate is AutomationActionStep =>
    isAction(candidate) && candidate.uses === sendMessage;
  if (isMessage(step)) return { when: "always" as const, step };
  const conditional = onlyStepWhen(step, whenFailed);
  return isMessage(conditional)
    ? { when: "failed" as const, step: conditional }
    : undefined;
};

/** Changes nothing for `custom` and for a step whose clean-up somebody wrote. Keeps the name and the time limit of a clean-up. */
export const withAfterRun = (
  definition: AutomationDefinition,
  createStepId: string,
  to: AfterRun,
): AutomationDefinition => {
  const next = structuredClone(definition);
  const all = createdIn(next);
  const index = all.findIndex(({ step }) => step.id === createStepId);
  const current = afterRunOf(next, createStepId);
  if (index === -1 || to === "custom" || current === "custom" || current === to)
    return definition;
  const created = all[index];
  const { undo } = created;
  const input = undoneBy(created);
  if (to === "keep") created.step.keep = true;
  else delete created.step.keep;
  editEnd(next, created.steps, (end) => {
    const [written] = end.filter((step) => settingOf(created, step));
    const others = removeFrom(end, (step) => step === written);
    if (!undo || !input || (to !== "delete" && to !== "delete-if-succeeded"))
      return others;
    const removal = (written && actionIn(written, whenSucceeded)) ?? {
      id: freeId(next, `delete-${createStepId}`),
      uses: undo.uses,
      with: input,
    };
    const step: AutomationDefinitionStep =
      to === "delete"
        ? removal
        : conditionStep(
            freeId(next, `if-succeeded-${createStepId}`),
            whenSucceeded,
            removal,
          );
    // Before the message, which tells what is left, and before what was created earlier and this may still use.
    const later = others.findIndex(
      (other) =>
        messageOf(other) ||
        all.slice(0, index).some((earlier) => settingOf(earlier, other)),
    );
    const place = later === -1 ? others.length : later;
    return [...others.slice(0, place), step, ...others.slice(place)];
  });
  return next;
};

const conditionStep = (
  id: string,
  condition: AutomationConditionExpression,
  step: AutomationDefinitionStep,
): AutomationConditionStep => ({
  id,
  type: "condition",
  condition: structuredClone(condition),
  then: [step],
});

const isRefLike = (value: unknown): value is ManagedRef =>
  typeof value === "object" &&
  value !== null &&
  !("$input" in value) &&
  !hasActionInputBinding(value);

/** The text with its values. A plain text shows its braces, so they are doubled. */
const writtenText = (text: unknown) => {
  if (typeof text === "string") return text.replaceAll("{", "{{");
  return fieldText(text) ?? undefined;
};

export const tellMeOf = (definition: AutomationDefinition): TellMe => {
  const end = endOf(definition.spec.steps)?.steps ?? [];
  let messages = 0;
  visitAutomationSteps(end, (step) => {
    if (isAction(step) && step.uses === sendMessage) messages += 1;
  });
  if (messages === 0) return { when: "never" };
  const [message] = end.flatMap((step) => messageOf(step) ?? []);
  if (messages > 1 || !message) return { when: "custom" };
  const { destination, text } = message.step.with;
  const written = writtenText(text);
  return {
    when: message.when,
    ...(isRefLike(destination) && { destination }),
    ...(written !== undefined && { text: written }),
  };
};

/** Changes nothing for `custom` and for messages that somebody wrote. The message comes last and keeps what it is not about. */
export const withTellMe = (
  definition: AutomationDefinition,
  to: TellMe,
): AutomationDefinition => {
  const current = tellMeOf(definition);
  if (to.when === "custom" || current.when === "custom") return definition;
  const next = structuredClone(definition);
  editEnd(next, next.spec.steps, (end) => {
    const [written] = end.flatMap((step) => messageOf(step)?.step ?? []);
    const others = removeFrom(end, messageOf);
    if (to.when !== "failed" && to.when !== "always") return others;
    const keptText = to.when === current.when && written?.with.text;
    const message: AutomationActionStep = {
      ...(written ?? { id: freeId(next, "tell-me"), uses: sendMessage }),
      with: {
        ...written?.with,
        ...(to.destination && { destination: to.destination }),
        text:
          to.text === undefined && keptText
            ? keptText
            : { $text: to.text ?? defaultTexts[to.when] },
      },
    };
    return [
      ...others,
      to.when === "always"
        ? message
        : conditionStep(freeId(next, "if-failed"), whenFailed, message),
    ];
  });
  return next;
};
