import assert from "node:assert/strict";
import { test } from "node:test";
import {
  consoleSessionSchema,
  createConsoleSessionSchema,
  machineConsoleInfoSchema,
  revokeConsoleSessionsSchema,
  updateConsoleSettingsSchema,
} from "./console";
import { keyboardLayouts } from "./limits";
import { accepted, type Change, changed } from "./testing/bodies";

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

test("a console answer drops what it does not know", () => {
  const info = {
    vnc: { state: "ready", reason: null, hasPassword: true },
    pointer: "tablet",
    clipboard: { state: "agent-disconnected", reason: null },
    keyboardLayout: "ch-de",
    automation: { automation: "idle", viewerInput: "allow" },
  };
  assert.deepEqual(
    machineConsoleInfoSchema.parse(changed(info, ["vnc.password", "x"])),
    info,
  );
  const session = {
    sessionId: "s",
    path: "/console/vm/sessions/s",
    expiresAt: "2026-12-23T00:00:00.000Z",
    capabilities: { control: true, clipboard: false },
    clipboard: "unavailable",
    pointer: "relative-only",
    resizable: "unknown",
  };
  // The same field list refuses unknown fields only when it is sent.
  assert.deepEqual(
    consoleSessionSchema.parse(changed(session, ["capabilities.more", 1])),
    session,
  );
});
