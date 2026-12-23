import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import type {
  AutomationDefinition,
  AutomationDefinitionStep,
} from "./definition";
import {
  administratorOnlyTargets,
  targetCapabilities,
  targetCapabilityPermissions,
  undeclaredNeeds,
  unsupportedSteps,
  type TargetCapability,
  type WorkflowTargetKind,
} from "./target-capabilities";

const needs: Record<string, readonly TargetCapability[]> = {
  "machine.start": ["start"],
  "machine.waitForState": ["state"],
  "debug.log": [],
};
const needsOf = (uses: string) => needs[uses] ?? undeclaredNeeds;

const workflow = (steps: AutomationDefinitionStep[]) =>
  ({
    metadata: { name: "Test" },
    spec: { steps },
  }) as AutomationDefinition;

describe("target capabilities", () => {
  it("names the steps a kind cannot run, in every branch", () => {
    const definition = workflow([
      {
        id: "start",
        uses: "machine.start",
        with: {},
        onFailure: { steps: [{ id: "tap", uses: "android.tap", with: {} }] },
      },
      {
        id: "loop",
        type: "repeat",
        count: 1,
        maxIterations: 1,
        steps: [{ id: "log", uses: "debug.log", with: {} }],
      },
    ]);
    assert.deepEqual(unsupportedSteps(definition, needsOf, "virtual-machine"), [
      { id: "tap", uses: "android.tap" },
    ]);
    assert.deepEqual(unsupportedSteps(definition, needsOf, "device"), [
      { id: "start", uses: "machine.start" },
    ]);
  });

  it("names a step that waits for a state the kind never has", () => {
    const wait = (id: string, state?: unknown) => ({
      id,
      uses: "machine.waitForState",
      with: state === undefined ? {} : { state },
    });
    const definition = workflow([
      wait("default"),
      wait("off", "shut-off"),
      wait("typo", "sleeping"),
      wait("bound", { $ref: { source: "stepOutput" } }),
    ]);
    assert.deepEqual(unsupportedSteps(definition, needsOf, "virtual-machine"), [
      { id: "typo", uses: "machine.waitForState", state: "sleeping" },
    ]);
    assert.equal(unsupportedSteps(definition, needsOf, "device").length, 4);
  });

  it("keeps the states of a kind to that kind", () => {
    const wait = (state: string) =>
      workflow([{ id: state, uses: "machine.waitForState", with: { state } }]);
    const refuses = (kind: WorkflowTargetKind, state: string) =>
      unsupportedSteps(wait(state), needsOf, kind).length === 1;
    assert.equal(refuses("container", "guest-agent"), true);
    assert.equal(refuses("virtual-machine", "healthy"), true);
    assert.equal(refuses("container", "healthy"), false);
    assert.equal(refuses("virtual-machine", "guest-agent"), false);
  });

  it("leaves containers to administrators, as no permission stands for them", () => {
    assert.deepEqual(administratorOnlyTargets, ["container"]);
    assert.deepEqual(targetCapabilityPermissions.container, {});
  });

  it("offers snapshots of virtual machines only", () => {
    const kinds = Object.entries(targetCapabilities)
      .filter(([, capabilities]) => capabilities.includes("snapshots"))
      .map(([kind]) => kind);
    assert.deepEqual(kinds, ["virtual-machine"]);
    assert.equal(
      targetCapabilityPermissions["virtual-machine"].snapshots,
      "virtual-machines:manage-snapshots",
    );
  });

  it("has a permission for everything a virtual machine offers", () => {
    for (const capability of targetCapabilities["virtual-machine"])
      assert.ok(targetCapabilityPermissions["virtual-machine"][capability]);
  });
});
