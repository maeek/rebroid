import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import type {
  AutomationDefinition,
  AutomationDefinitionStep,
} from "./definition";
import {
  kindsThatRun,
  targetCapabilities,
  targetCapabilityPermissions,
  targetConflict,
  undeclaredNeeds,
  unsupportedSteps,
  type TargetCapability,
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
    assert.deepEqual(
      unsupportedSteps(
        definition,
        needsOf,
        targetCapabilities["virtual-machine"],
      ),
      [{ id: "tap", uses: "android.tap" }],
    );
    assert.deepEqual(
      unsupportedSteps(definition, needsOf, targetCapabilities.device),
      [{ id: "start", uses: "machine.start" }],
    );
  });

  it("lists the kinds that run every step", () => {
    const step = (uses: string) => ({ id: uses, uses, with: {} });
    const kinds = (...uses: string[]) =>
      kindsThatRun(workflow(uses.map(step)), needsOf);
    assert.deepEqual(kinds("debug.log"), ["device", "virtual-machine"]);
    assert.deepEqual(kinds("debug.log", "android.tap"), ["device"]);
    assert.deepEqual(kinds("machine.start"), ["virtual-machine"]);
    assert.deepEqual(kinds("machine.start", "android.tap"), []);
  });

  it("names a step per kind only when no kind runs the workflow", () => {
    const step = (id: string, uses: string) => ({ id, uses, with: {} });
    const start = step("start", "machine.start");
    const tap = step("tap", "android.tap");
    assert.equal(targetConflict(workflow([start]), needsOf), null);
    assert.deepEqual(targetConflict(workflow([start, tap]), needsOf), {
      device: { id: "start", uses: "machine.start" },
      "virtual-machine": { id: "tap", uses: "android.tap" },
    });
  });

  it("has a permission for everything a virtual machine offers", () => {
    for (const capability of targetCapabilities["virtual-machine"])
      assert.ok(targetCapabilityPermissions["virtual-machine"][capability]);
  });
});
