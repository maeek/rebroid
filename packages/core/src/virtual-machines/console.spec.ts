import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createConsoleSessionSchema,
  revokeConsoleSessionsSchema,
  updateConsoleSettingsSchema,
} from "./console";
import { keyboardLayouts } from "./limits";
import { accepted, type Change } from "./testing/bodies";

test("console settings hold a keyboard layout Rebroid knows", () => {
  assert.deepEqual(
    accepted(updateConsoleSettingsSchema, { keyboardLayout: "us" }, [
      ...keyboardLayouts.map((id): Change => ["keyboardLayout", id]),
      ["keyboardLayout", undefined],
      ["keyboardLayout", null],
      ["keyboardLayout", "US"],
      ["keyboardLayout", "xx"],
      ["more", 1],
    ]),
    keyboardLayouts.map(() => "keyboardLayout"),
  );
});

test("a console session names both capabilities", () => {
  assert.deepEqual(
    accepted(
      createConsoleSessionSchema,
      { capabilities: { control: true, clipboard: false } },
      [
        ["capabilities.control", false],
        ["capabilities", undefined],
        ["capabilities", []],
        ["capabilities.control", undefined],
        ["capabilities.clipboard", "true"],
        ["capabilities.view", true],
        ["more", 1],
      ],
    ),
    ["capabilities.control"],
  );
});

test("a revocation names 1 to 256 accounts", () => {
  assert.deepEqual(
    accepted(revokeConsoleSessionsSchema, { ownerUserIds: ["alice"] }, [
      ["ownerUserIds", Array(256).fill("alice")],
      ["ownerUserIds.0", "x".repeat(200)],
      ["ownerUserIds", undefined],
      ["ownerUserIds", []],
      ["ownerUserIds", Array(257).fill("alice")],
      ["ownerUserIds.0", ""],
      ["ownerUserIds.0", " alice"],
      ["ownerUserIds.0", "x".repeat(201)],
      ["more", 1],
    ]),
    ["ownerUserIds", "ownerUserIds.0"],
  );
});
