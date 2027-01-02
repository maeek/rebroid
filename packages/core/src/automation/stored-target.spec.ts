import { describe, it } from "vitest";
import { strict as assert } from "node:assert";
import {
  isSameTarget,
  noMachineColumns,
  noMachineHostId,
  storedMachineOf,
  storedTargetColumns,
  storedTargetOf,
  targetIdOf,
  targetKindOnHost,
} from "./stored-target";
import {
  workflowTargetKinds,
  type WorkflowTargetKind,
} from "./target-capabilities";
import type { WorkflowTargetRef } from "./targets";

const id = "977a921e-afc2-42d2-b616-bdd688739212";
const targets: Record<WorkflowTargetKind, WorkflowTargetRef> = {
  device: { kind: "device", id },
  "virtual-machine": { kind: "virtual-machine", hostId: "lab", uuid: id },
  "container-workspace": { kind: "container-workspace", id },
  container: { kind: "container", name: "web" },
};

describe("the stored form of a machine", () => {
  it("keeps every kind, and tells the kind from the host alone", () => {
    for (const kind of workflowTargetKinds) {
      const columns = storedTargetColumns(targets[kind]);
      assert.deepEqual(storedTargetOf(columns), targets[kind]);
      assert.equal(targetKindOnHost(columns.targetHostId), columns.targetKind);
      assert.equal(columns.targetDeviceId, targetIdOf(targets[kind]));
    }
  });

  it("keeps the host of a container behind an agent", () => {
    const far: WorkflowTargetRef = {
      ...targets.container,
      hostId: id,
    } as never;
    const columns = storedTargetColumns(far);
    assert.equal(targetKindOnHost(columns.targetHostId), "container");
    assert.deepEqual(storedTargetOf(columns), far);
    assert.equal(isSameTarget(far, targets.container), false);
    const own = { ...targets.container, hostId: "local" } as WorkflowTargetRef;
    assert.ok(isSameTarget(own, targets.container));
  });

  it("takes no machine for none of the kinds", () => {
    assert.equal(targetKindOnHost(noMachineHostId), undefined);
    assert.equal(storedMachineOf(noMachineColumns("workflow")), null);
    assert.deepEqual(
      storedMachineOf(storedTargetColumns(targets.device)),
      targets.device,
    );
  });

  it("takes one id on two hosts or of two kinds for two machines", () => {
    const machine = targets["virtual-machine"];
    assert.ok(isSameTarget(machine, { ...machine }));
    const other = { kind: "virtual-machine", hostId: "attic", uuid: id };
    assert.equal(isSameTarget(machine, other as WorkflowTargetRef), false);
    assert.equal(
      isSameTarget(targets.device, targets["container-workspace"]),
      false,
    );
  });
});
