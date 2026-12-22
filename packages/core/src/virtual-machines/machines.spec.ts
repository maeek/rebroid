import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createMachineSnapshotSchema,
  setMachineAutostartSchema,
} from "./machines";

const accepts = (
  schema: { safeParse(value: unknown): { success: boolean } },
  value: unknown,
) => schema.safeParse(value).success;

test("an autostart request is one flag", () => {
  assert.equal(accepts(setMachineAutostartSchema, { enabled: false }), true);
  for (const body of [
    {},
    { enabled: null },
    { enabled: "yes" },
    { enabled: true, more: 1 },
  ])
    assert.equal(
      accepts(setMachineAutostartSchema, body),
      false,
      JSON.stringify(body),
    );
});

test("a snapshot request takes a libvirt-safe name and a trimmed description", () => {
  assert.deepEqual(
    createMachineSnapshotSchema.parse({
      name: "a".repeat(64),
      description: ` ${"x".repeat(500)} `,
    }),
    { name: "a".repeat(64), description: "x".repeat(500) },
  );
  assert.equal(
    accepts(createMachineSnapshotSchema, { name: "before-1.0_a" }),
    true,
  );
  for (const body of [
    {},
    { name: "" },
    { name: "-a" },
    { name: " a" },
    { name: "a/b" },
    { name: "a".repeat(65) },
    { name: "a", description: null },
    { name: "a", description: "x".repeat(501) },
    { name: "a", more: 1 },
  ])
    assert.equal(
      accepts(createMachineSnapshotSchema, body),
      false,
      JSON.stringify(body),
    );
});
