import assert from "node:assert/strict";
import { test } from "node:test";
import {
  consoleSessionSchema,
  createConsoleSessionSchema,
  machineConsoleInfoSchema,
  machineRdpInfoSchema,
  revokeConsoleSessionsSchema,
  trustRdpCertificateSchema,
  updateConsoleSettingsSchema,
  updateRdpAddressSchema,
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
        ["protocol", "rdp"],
        ["protocol", "spice"],
        ["protocol", null],
        ["duringAutomation", true],
        ["duringAutomation", "true"],
        ["more", 1],
      ],
    ),
    ["capabilities.control", "protocol", "duringAutomation"],
  );
});

test("a console session is VNC and is not opened during a workflow unless it says so", () => {
  const capabilities = { control: true, clipboard: true };
  assert.deepEqual(createConsoleSessionSchema.parse({ capabilities }), {
    capabilities,
    protocol: "vnc",
    duringAutomation: false,
    askSignIn: false,
  });
});

test("a trusted certificate is a lower-case SHA-256 fingerprint", () => {
  const fingerprint = "0123456789abcdef".repeat(4);
  assert.deepEqual(
    accepted(trustRdpCertificateSchema, { fingerprint }, [
      ["fingerprint", "f".repeat(64)],
      ["fingerprint", "F".repeat(64)],
      ["fingerprint", "f".repeat(63)],
      ["fingerprint", "f".repeat(65)],
      ["fingerprint", "ab:cd"],
      ["fingerprint", null],
      ["fingerprint", undefined],
      ["more", 1],
    ]),
    ["fingerprint"],
  );
});

test("an RDP address is text or null, trimmed", () => {
  assert.deepEqual(
    accepted(updateRdpAddressSchema, { address: "192.0.2.10" }, [
      ["address", null],
      ["address", "2001:db8::10"],
      ["address", undefined],
      ["address", ""],
      ["address", "  "],
      ["address", "1".repeat(46)],
      ["address", 3232235777],
      ["port", 3390],
    ]),
    ["address", "address"],
  );
  assert.deepEqual(updateRdpAddressSchema.parse({ address: " 192.0.2.10 " }), {
    address: "192.0.2.10",
  });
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
  const rdp = {
    state: "available",
    addresses: ["192.0.2.10"],
    storedAddress: null,
    certificate: { state: "none", pinned: null, offered: null },
    signInId: null,
  };
  assert.deepEqual(
    machineRdpInfoSchema.parse(changed(rdp, ["certificate.chain", []])),
    rdp,
  );
  const session = {
    sessionId: "s",
    protocol: "vnc",
    path: "/console/vm/sessions/s",
    expiresAt: "2026-12-23T00:00:00.000Z",
    capabilities: { control: true, clipboard: false },
    clipboard: "unavailable",
    pointer: "relative-only",
    resizable: "unknown",
    signIn: null,
  };
  // The same field list refuses unknown fields only when it is sent.
  assert.deepEqual(
    consoleSessionSchema.parse(changed(session, ["capabilities.more", 1])),
    session,
  );
});
