import { describe, it } from "vitest";
import { strict as assert } from "node:assert";
import { workflowTargetSchema } from "./targets";

describe("workflowTargetSchema", () => {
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
      { kind: "container", name: "db", hostId: "../lab" },
    ])
      assert.equal(workflowTargetSchema.safeParse(target).success, false);
  });
});
