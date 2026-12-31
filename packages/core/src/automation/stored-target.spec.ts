import { describe, it } from "vitest";
import { strict as assert } from "node:assert";
import {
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
});
