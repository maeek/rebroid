import assert from "node:assert/strict";
import { test } from "node:test";
import { machineStreamEventSchema } from "./stream";
import { accepted, changed } from "./testing/bodies";

const console = { automation: "active", viewerInput: "block" };
const snapshot = {
  kind: "snapshot",
  hosts: [],
  machines: [],
  consoles: [{ hostId: "a", uuid: "u", console }],
};

test("a snapshot names the held consoles only when there are some", () => {
  const without = changed(snapshot, ["consoles", undefined]);
  assert.deepEqual(machineStreamEventSchema.parse(without), without);
  assert.deepEqual(
    accepted(machineStreamEventSchema, snapshot, [
      ["hosts", undefined],
      ["machines", undefined],
      ["consoles", undefined],
      ["consoles", null],
    ]),
    ["consoles"],
  );
});

test("an event carries what its kind needs", () => {
  const removed = { kind: "machine-removed", hostId: "a", uuid: "u" };
  const held = { kind: "console", hostId: "a", uuid: "u", console };
  assert.deepEqual(
    accepted(machineStreamEventSchema, removed, [
      ["more", 1],
      ["uuid", undefined],
      ["kind", "console"],
      ["kind", "newer"],
    ]),
    ["more"],
  );
  assert.deepEqual(machineStreamEventSchema.parse(held), held);
});
