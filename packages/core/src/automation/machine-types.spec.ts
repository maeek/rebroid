import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  availableMachineTypes,
  isWorkflowMachineType,
  machineTypeIssue,
  machineTypeTargets,
  workflowMachineTypes,
  worksOnType,
} from "./machine-types";
import { workflowTargetKinds } from "./target-capabilities";

describe("workflow machine types", () => {
  it("offers every kind of target once, and containers not yet", () => {
    assert.deepEqual(availableMachineTypes, ["android", "virtual-machine"]);
    assert.deepEqual(
      availableMachineTypes.map((type) => machineTypeTargets[type]),
      workflowTargetKinds.filter((kind) => kind !== "container"),
    );
  });

  it("says why a type does not run on a kind of target", () => {
    const device = { kind: "device", noun: "a device" } as const;
    assert.equal(machineTypeIssue("android", device), null);
    assert.equal(
      machineTypeIssue("virtual-machine", device),
      "This workflow is for virtual machines and cannot run on a device.",
    );
    assert.equal(
      machineTypeIssue("docker", device),
      "This workflow is for Docker containers and cannot run on a device.",
    );
  });

  it("tells which steps work on a type", () => {
    assert.ok(worksOnType("android", ["android"]));
    assert.ok(worksOnType("virtual-machine", ["start", "state"]));
    for (const type of workflowMachineTypes) assert.ok(worksOnType(type, []));
    assert.equal(worksOnType("android", ["start"]), false);
    assert.equal(worksOnType("virtual-machine", ["android", "start"]), false);
    assert.equal(worksOnType("docker", ["android"]), false);
  });

  it("knows its own names only", () => {
    assert.ok(workflowMachineTypes.every(isWorkflowMachineType));
    for (const value of ["device", "text", "constructor", null, undefined, 1])
      assert.equal(isWorkflowMachineType(value), false);
  });
});
