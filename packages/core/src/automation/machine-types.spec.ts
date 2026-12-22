import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  availableMachineTypes,
  isWorkflowMachineType,
  machineTypeTargets,
  workflowMachineTypes,
} from "./machine-types";
import { workflowTargetKinds } from "./target-capabilities";

describe("workflow machine types", () => {
  it("offers every kind of target once, and Docker not yet", () => {
    assert.deepEqual(availableMachineTypes, ["android", "virtual-machine"]);
    assert.deepEqual(
      availableMachineTypes.map((type) => machineTypeTargets[type]),
      workflowTargetKinds,
    );
  });

  it("knows its own names only", () => {
    assert.ok(workflowMachineTypes.every(isWorkflowMachineType));
    for (const value of ["device", "text", "constructor", null, undefined, 1])
      assert.equal(isWorkflowMachineType(value), false);
  });
});
