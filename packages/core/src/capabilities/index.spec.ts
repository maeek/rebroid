import { test } from "vitest";
import assert from "node:assert/strict";
import {
  featureFlagKeys,
  featureOwners,
  features,
  securityCheckIds,
  serviceNames,
  shutdownItemKinds,
} from "./index";

/** Key, default, disable policy and dependencies: stored settings and running deployments rely on them. */
const expected = [
  ["feature.docker", true, "block_new", []],
  ["feature.android", true, "stop_active", ["feature.docker"]],
  ["feature.external-devices", false, "stop_active", ["feature.android"]],
  ["feature.display-virtual", false, "drain_active", []],
  ["feature.display-webrtc", true, "drain_active", []],
  ["feature.firewall", true, "stop_active", []],
  ["feature.egress-gateways", true, "block_new", ["feature.firewall"]],
  ["feature.ocr", true, "block_new", []],
  ["feature.ai", false, "block_new", []],
  ["feature.workflows", true, "drain_active", []],
  ["feature.mcp", false, "block_new", ["feature.workflows"]],
  ["feature.image-builder", true, "drain_active", ["feature.docker"]],
  ["feature.resource-quota", true, "block_new", []],
  ["feature.virtual-machines", false, "block_new", []],
  ["feature.container-workspaces", false, "stop_active", ["feature.docker"]],
  ["feature.remote-desktops", false, "stop_active", []],
  ["feature.agents", true, "stop_active", []],
];

test("the features keep their defaults, disable policies and dependencies", () => {
  assert.deepEqual(
    featureFlagKeys.map((key) => {
      const { defaultEnabled, disablePolicy, dependencies } = features[key];
      return [key, defaultEnabled, disablePolicy, dependencies];
    }),
    expected,
  );
});

test("a feature comes after the ones it depends on", () => {
  for (const [index, key] of featureFlagKeys.entries())
    for (const dependency of features[key].dependencies)
      assert.ok(
        featureFlagKeys.indexOf(dependency) < index,
        `${key} comes before ${dependency}`,
      );
});

test("the lists hold what the capabilities name, once each", () => {
  assert.deepEqual(featureOwners, [
    "docker",
    "android-apps",
    "display",
    "network-policy",
    "automations",
    "container-images",
    "open-machine-ledger",
    "virtual-machines",
    "container-workspaces",
    "remote-desktops",
    "host-agents",
  ]);
  assert.deepEqual(shutdownItemKinds, [
    "managed-device",
    "external-device",
    "container-workspace",
    "remote-desktop-session",
    "agent",
  ]);
  assert.deepEqual(serviceNames, [
    "display-sidecar",
    "external-adb",
    "firewall-agent",
    "egress-adapter",
    "ocr-sidecar",
    "stream-relay",
  ]);
  assert.deepEqual(securityCheckIds, [
    "container_profile",
    "container_security_options",
    "device_mappings",
    "cgroup_namespace",
    "cgroup_version",
    "engine_seccomp",
    "user_namespaces",
    "unprivileged_bpf",
    "host_virtualization",
    "host_gpu",
    "kernel_updates",
    "vm_host_key_pinning",
    "vm_host_key_storage",
    "vm_ssh_access",
    "vm_console_limits",
    "workspace_lan_access",
  ]);
});
