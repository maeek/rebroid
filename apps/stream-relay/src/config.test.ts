import { test } from "vitest";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createStreamRelayConfig } from "./config";

test("works without settings", () => {
  const { getSecret, ...config } = createStreamRelayConfig({
    STREAM_RELAY_SHARED_SECRET_FILE: "/nonexistent/secret",
  });
  assert.deepEqual(config, {
    version: "dev",
    logLevel: "info",
    socketPath: "/run/rebroid-stream/relay.sock",
    workspaceSubnets: [{ network: "10.213.0.0", prefix: 16 }],
  });
  assert.equal(getSecret(), "");
});

test("reads several workspace ranges", () => {
  const { workspaceSubnets } = createStreamRelayConfig({
    WORKSPACE_SUBNETS: "10.99.0.0/16, 192.168.40.0/24",
  });
  assert.deepEqual(workspaceSubnets, [
    { network: "10.99.0.0", prefix: 16 },
    { network: "192.168.40.0", prefix: 24 },
  ]);
});

for (const value of [
  "",
  "0.0.0.0/0",
  "10.0.0.0/8",
  "10.213.0.0/28",
  "203.0.113.0/24",
  "10.213.0.0/16,",
  "fd00::/16",
  "workspaces",
]) {
  test(`refuses "${value}" as the workspace ranges`, () => {
    assert.throws(
      () => createStreamRelayConfig({ WORKSPACE_SUBNETS: value }),
      /private IPv4 ranges/,
    );
  });
}

test("finds a secret that is written after the start", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "relay-config-"));
  t.onTestFinished(() => rmSync(directory, { recursive: true, force: true }));
  const file = join(directory, "secret");
  const { getSecret } = createStreamRelayConfig({
    STREAM_RELAY_SHARED_SECRET_FILE: file,
  });
  assert.equal(getSecret(), "");
  writeFileSync(file, "late-secret\n");
  assert.equal(getSecret(), "late-secret");
});
