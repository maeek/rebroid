import { describe, it } from "vitest";
import { strict as assert } from "node:assert";
import { machineTypeTargets, workflowMachineTypes } from "./machine-types";
import { workflowTargetKinds } from "./target-capabilities";

describe("workflow machine types", () => {
  it("has one type for every kind of target", () => {
    assert.deepEqual(
      workflowMachineTypes.map((type) => machineTypeTargets[type]).sort(),
      [...workflowTargetKinds].sort(),
    );
  });
});
