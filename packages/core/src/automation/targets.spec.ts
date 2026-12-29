import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { workflowTargetSchema } from "./targets";

const uuid = "A0000000-0000-0000-0000-00000000000F";

describe("workflowTargetSchema", () => {
  it("reads a device, and a virtual machine with its UUID in lower case", () => {
    assert.deepEqual(workflowTargetSchema.parse({ kind: "device", id: "d1" }), {
      kind: "device",
      id: "d1",
    });
    assert.deepEqual(
      workflowTargetSchema.parse({
        kind: "virtual-machine",
        hostId: "local",
        uuid,
      }),
      { kind: "virtual-machine", hostId: "local", uuid: uuid.toLowerCase() },
    );
  });

  it("refuses an unknown kind and a field of the other kind", () => {
    for (const target of [
      { kind: "volume", name: "db" },
      { kind: "device", id: "d1", hostId: "local" },
      { kind: "virtual-machine", uuid },
      { kind: "virtual-machine", hostId: "local", uuid: "d1" },
    ])
      assert.equal(workflowTargetSchema.safeParse(target).success, false);
  });

  it("reads a container workspace by its id, in lower case and without a host", () => {
    assert.deepEqual(
      workflowTargetSchema.parse({ kind: "container-workspace", id: uuid }),
      { kind: "container-workspace", id: uuid.toLowerCase() },
    );
    for (const target of [
      { kind: "container-workspace", id: "../other" },
      { kind: "container-workspace", id: uuid, hostId: "local" },
    ])
      assert.equal(workflowTargetSchema.safeParse(target).success, false);
  });

  it("reads a container by its name, with the id a person picked", () => {
    const id = "0a".repeat(32);
    for (const target of [
      { kind: "container", name: "shop-db-1" },
      { kind: "container", name: "shop-db-1", id },
    ])
      assert.deepEqual(workflowTargetSchema.parse(target), target);
    for (const target of [
      { kind: "container" },
      { kind: "container", name: "/db" },
      { kind: "container", name: "web/db" },
      { kind: "container", name: "-db" },
      { kind: "container", name: "d".repeat(256) },
      { kind: "container", name: "db", id: id.slice(1) },
      { kind: "container", name: "db", id: id.toUpperCase() },
      { kind: "container", name: "db", hostId: "local" },
    ])
      assert.equal(workflowTargetSchema.safeParse(target).success, false);
  });
});
