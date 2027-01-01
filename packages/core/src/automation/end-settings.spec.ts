import { describe, expect, it } from "vitest";
import type {
  AutomationDefinition,
  AutomationDefinitionStep,
} from "./definition";
import {
  afterRunOf,
  tellMeOf,
  withAfterRun,
  withTellMe,
  type AfterRun,
} from "./end-settings";

const create = (id: string): AutomationDefinitionStep => ({
  id,
  uses: "rebroid.vm.createFromTemplate",
  with: { template: { id: "debian" }, start: true },
});
const workflow = (steps: AutomationDefinitionStep[]): AutomationDefinition => ({
  apiVersion: "rebroid.io/automation/v3",
  kind: "Workflow",
  metadata: { name: "Check" },
  spec: { inputs: [], steps },
});
const idsAtEnd = ({ spec }: AutomationDefinition) => {
  const end = spec.steps.at(-1);
  return end && "type" in end && end.type === "always"
    ? end.steps.map(({ id }) => id)
    : null;
};
const endSteps = ({ spec }: AutomationDefinition) => {
  const end = spec.steps.at(-1);
  if (!end || !("type" in end) || end.type !== "always")
    throw new Error("No end");
  return end.steps;
};
const destination = { id: "phone", label: "Phone (ntfy)" };

describe("what happens to what a step creates", () => {
  it.each<AfterRun>(["delete", "delete-if-succeeded", "keep", null])(
    "reads back %s and goes back to nothing",
    (setting) => {
      const before = workflow([create("vm")]);
      const set = withAfterRun(before, "vm", setting);
      expect(afterRunOf(set, "vm")).toBe(setting);
      expect(withAfterRun(set, "vm", setting)).toEqual(set);
      expect(withAfterRun(set, "vm", null)).toEqual(before);
    },
  );

  it("deletes the last one first and then tells", () => {
    let definition = withTellMe(workflow([create("one"), create("two")]), {
      when: "failed",
      destination,
    });
    definition = withAfterRun(definition, "one", "delete");
    definition = withAfterRun(definition, "two", "delete-if-succeeded");
    expect(idsAtEnd(definition)).toEqual([
      "if-succeeded-two",
      "delete-one",
      "if-failed",
    ]);
  });

  it("cleans up on each machine of a block", () => {
    const before = workflow([
      {
        id: "phones",
        type: "machines",
        machineType: "android",
        on: [{ kind: "device", id: "one" }],
        steps: [create("vm")],
      },
    ]);
    const after = withAfterRun(before, "vm", "delete");
    expect(afterRunOf(after, "vm")).toBe("delete");
    expect(after.spec.steps).toHaveLength(1);
  });

  it("keeps the name and the time limit that somebody gave a clean-up", () => {
    const set = withAfterRun(workflow([create("vm")]), "vm", "delete");
    const own = { name: "Remove it", timeoutMs: 900_000 };
    Object.assign(endSteps(set)[0], own);
    expect(withAfterRun(set, "vm", "delete")).toEqual(set);
    const conditional = withAfterRun(set, "vm", "delete-if-succeeded");
    expect(endSteps(conditional)).toMatchObject([{ then: [own] }]);
    expect(withAfterRun(conditional, "vm", "delete")).toEqual(set);
  });

  it("leaves a clean-up that somebody wrote", () => {
    const set = withAfterRun(workflow([create("vm")]), "vm", "delete");
    const changed = structuredClone(set);
    Object.assign(endSteps(changed)[0], { onFailure: "continue" });
    expect(afterRunOf(changed, "vm")).toBe("custom");
    expect(withAfterRun(changed, "vm", "keep")).toBe(changed);
  });
});

describe("messages about how it ended", () => {
  it("come last, keep their own text and go away with their block", () => {
    const before = workflow([create("vm")]);
    const failed = withTellMe(before, {
      when: "failed",
      destination,
      text: "Oh no: {run.error}",
    });
    expect(tellMeOf(failed)).toEqual({
      when: "failed",
      destination,
      text: "Oh no: {run.error}",
    });
    expect(
      tellMeOf(withTellMe(failed, { when: "failed", destination })).text,
    ).toBe("Oh no: {run.error}");
    const always = withTellMe(failed, { when: "always", destination });
    expect(tellMeOf(always)).toMatchObject({
      when: "always",
      text: "The workflow ended: {run.outcome}",
    });
    expect(withTellMe(always, { when: "never" })).toEqual(before);
  });

  it("keep the rest of a message that somebody changed", () => {
    const before = withTellMe(workflow([create("vm")]), { when: "always" });
    Object.assign(endSteps(before)[0], {
      name: "Tell the team",
      with: {
        destination: { $input: "where" },
        title: "VM",
        text: "Done {really}",
      },
    });
    const now = tellMeOf(before);
    expect(now).toEqual({ when: "always", text: "Done {{really}" });
    expect(withTellMe(before, { when: "always" })).toEqual(before);
    expect(
      endSteps(withTellMe(before, { ...now, when: "failed" })),
    ).toMatchObject([
      {
        then: [
          {
            name: "Tell the team",
            with: {
              destination: { $input: "where" },
              title: "VM",
              text: { $text: "Done {{really}" },
            },
          },
        ],
      },
    ]);
  });

  it("are not touched when a step in the middle sends one", () => {
    const own = workflow([
      { id: "hello", uses: "rebroid.notification.send", with: { text: "Hi" } },
    ]);
    expect(tellMeOf(own)).toEqual({ when: "never" });
    const end = withTellMe(own, { when: "always", destination });
    const twice = structuredClone(end);
    endSteps(twice).push({
      id: "again",
      uses: "rebroid.notification.send",
      with: { text: "Hi" },
    });
    expect(tellMeOf(twice)).toEqual({ when: "custom" });
    expect(withTellMe(twice, { when: "never" })).toBe(twice);
  });
});
