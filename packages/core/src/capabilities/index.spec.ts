import assert from "node:assert/strict";
import { test } from "node:test";
import {
  capabilities,
  type FeatureFlagKey,
  featureFlagKeys,
  type FeatureOwner,
  featureOwners,
  features,
  type SecurityCheckId,
  securityCheckIds,
  type ServiceName,
  serviceNames,
  setupOptions,
  type ShutdownItemKind,
  shutdownItemKinds,
  type UsageSetupOptionId,
  usageSetupOptionIds,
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

test("no two capabilities have the same feature", () => {
  const keys = capabilities.flatMap((capability) =>
    Object.keys(capability.features),
  );
  assert.deepEqual(keys, [...new Set(keys)]);
});

test("a feature comes after the ones it depends on", () => {
  for (const [index, key] of featureFlagKeys.entries())
    for (const dependency of features[key].dependencies)
      assert.ok(
        featureFlagKeys.indexOf(dependency) < index,
        `${key} comes before ${dependency}`,
      );
});

test("the display features are applied only while Android is on", () => {
  assert.deepEqual(
    featureFlagKeys.filter((key) => features[key].appliesWhile),
    ["feature.display-virtual", "feature.display-webrtc"],
  );
  for (const key of featureFlagKeys)
    assert.equal(
      features[key].appliesWhile,
      features[key].owner === "display" ? "feature.android" : undefined,
    );
});

test("only Docker and Android are shown while the flags cannot be read", () => {
  assert.deepEqual(
    featureFlagKeys.filter((key) => features[key].shownWhileUnknown),
    ["feature.docker", "feature.android"],
  );
});

test("a setup option needs only options that exist", () => {
  assert.deepEqual(setupOptions, [
    { id: "docker", features: ["feature.docker"], requires: [] },
    { id: "android", features: ["feature.android"], requires: ["docker"] },
    {
      id: "virtual-machines",
      features: ["feature.virtual-machines"],
      requires: [],
    },
    {
      id: "container-workspaces",
      features: ["feature.container-workspaces"],
      requires: ["docker"],
    },
    {
      id: "remote-desktops",
      features: ["feature.remote-desktops"],
      requires: [],
    },
  ]);
  assert.deepEqual(
    usageSetupOptionIds,
    setupOptions.map(({ id }) => id),
  );
  for (const { requires } of setupOptions)
    for (const id of requires) assert.ok(usageSetupOptionIds.includes(id), id);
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
  ]);
  assert.deepEqual(shutdownItemKinds, [
    "managed-device",
    "external-device",
    "container-workspace",
    "remote-desktop-session",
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

test("the types name only what the capabilities define", () => {
  // The compiler checks this: an unused directive is an error.
  const wrong = {
    // @ts-expect-error
    key: "feature.unknown" satisfies FeatureFlagKey,
    // @ts-expect-error
    owner: "nobody" satisfies FeatureOwner,
    // @ts-expect-error
    option: "kubernetes" satisfies UsageSetupOptionId,
    // @ts-expect-error
    item: "device" satisfies ShutdownItemKind,
    // @ts-expect-error
    check: "vm_unknown" satisfies SecurityCheckId,
    // @ts-expect-error
    service: "jellyfin" satisfies ServiceName,
  };
  const listed: readonly string[] = [
    ...featureFlagKeys,
    ...featureOwners,
    ...usageSetupOptionIds,
    ...shutdownItemKinds,
    ...securityCheckIds,
    ...serviceNames,
  ];
  for (const name of Object.values(wrong)) assert.ok(!listed.includes(name));
});
