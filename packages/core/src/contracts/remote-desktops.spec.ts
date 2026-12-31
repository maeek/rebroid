import { test } from "vitest";
import assert from "node:assert/strict";
import { isRemoteDesktopHost } from "./remote-desktop-values";
import {
  createRemoteDesktopSchema,
  trustRemoteDesktopSchema,
} from "./remote-desktops";

const desktop = {
  name: "Office PC",
  protocol: "rdp",
  host: "192.168.1.20",
  port: 3389,
};
const creates = (patch: object) =>
  createRemoteDesktopSchema.safeParse({ ...desktop, ...patch }).success;

test("a host is a name or an address and nothing around it", () => {
  for (const host of [
    "pc",
    "pc.example.com",
    "pc.example.com.",
    "my_pc.local",
    "10.0.0.5",
    "fe80::1",
    "2001:db8::20",
  ])
    assert.equal(isRemoteDesktopHost(host), true, host);
  for (const host of [
    "",
    "rdp://pc",
    "pc:3389",
    "[::1]",
    "pc/path",
    "a b",
    "a..b",
    "-pc",
    "fe80::1%eth0",
    `${"a".repeat(64)}.example`,
  ])
    assert.equal(isRemoteDesktopHost(host), false, host);
});

test("a remote desktop names a saved sign-in and never holds a secret", () => {
  assert.equal(creates({}), true);
  assert.equal(creates({ host: null }), false);
  assert.equal(creates({ port: 0 }), false);
  assert.equal(creates({ protocol: "spice" }), false);
  assert.equal(creates({ password: "secret" }), false);
  assert.equal(creates({ username: "ada" }), true);
  assert.equal(creates({ signInId: "mine" }), false);
  assert.equal(creates({ options: { command: "a\nb" } }), false);
});

test("a fingerprint is one of a certificate or a host key", () => {
  const trusts = (fingerprint: string) =>
    trustRemoteDesktopSchema.safeParse({ fingerprint }).success;
  assert.equal(trusts("a".repeat(64)), true);
  assert.equal(trusts(`SHA256:${"A".repeat(43)}`), true);
  assert.equal(trusts("A".repeat(64)), false);
  assert.equal(trusts("SHA256:short"), false);
});
