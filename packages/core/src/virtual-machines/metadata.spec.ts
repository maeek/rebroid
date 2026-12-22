import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assignMachineOwnerSchema,
  clearMachineOwnersSchema,
  ownerUserIdSchema,
  updateMachineMetadataSchema,
} from "./metadata";
import { accepted } from "./testing/bodies";

const details = {
  tags: ["prod"],
  note: "front end",
  displayName: "Web",
  icon: "ubuntu",
};

test("details are trimmed before their length is checked", () => {
  assert.deepEqual(
    updateMachineMetadataSchema.parse({
      tags: [` ${"t".repeat(32)} `],
      note: ` ${"n".repeat(2000)} `,
      displayName: ` ${"d".repeat(64)} `,
      icon: null,
    }),
    {
      tags: ["t".repeat(32)],
      note: "n".repeat(2000),
      displayName: "d".repeat(64),
      icon: null,
    },
  );
  assert.deepEqual(
    accepted(updateMachineMetadataSchema, details, [
      ["tags", Array(21).fill("t")],
      ["tags.0", "t".repeat(33)],
      ["tags.0", " "],
      ["note", "n".repeat(2001)],
      ["displayName", "d".repeat(65)],
      ["displayName", " "],
      ["icon", "beos"],
      ["more", 1],
    ]),
    [],
  );
});

test("a detail may be left out; null clears only the name and the icon", () => {
  assert.deepEqual(updateMachineMetadataSchema.parse({}), {});
  assert.deepEqual(
    accepted(updateMachineMetadataSchema, details, [
      ["tags", null],
      ["note", null],
      ["displayName", null],
      ["icon", null],
    ]),
    ["displayName", "icon"],
  );
});

test("an owner's id has up to 200 characters and no spaces around it", () => {
  for (const id of ["a", "a b", "x".repeat(200)])
    assert.ok(ownerUserIdSchema.safeParse(id).success, id);
  for (const id of ["", " ", " a", "a ", "a\n", "x".repeat(201), null])
    assert.ok(!ownerUserIdSchema.safeParse(id).success, String(id));
});

test("an owner is named or null, and clearing takes 1 to 256 accounts", () => {
  assert.ok(assignMachineOwnerSchema.safeParse({ ownerUserId: null }).success);
  assert.ok(!assignMachineOwnerSchema.safeParse({}).success);
  const clears = (count: number) =>
    clearMachineOwnersSchema.safeParse({
      ownerUserIds: Array(count).fill("alice"),
    }).success;
  assert.deepEqual([0, 1, 256, 257].map(clears), [false, true, true, false]);
});
