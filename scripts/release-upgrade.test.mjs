import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  changedSettings,
  earlierReleases,
  lostSettings,
  rebroidResources,
  servicesOf,
  storeCookies,
} from "./release-upgrade.mjs";

test("upgrades from the stable releases before this commit, newest first", () => {
  const tags = ["v2.0.0", "v2.0.0-rc.1", "v1.4.0", "v1.3.0"];
  assert.deepEqual(earlierReleases(tags, []), ["v2.0.0", "v1.4.0", "v1.3.0"]);
  // A release tag's own checks upgrade from the release before it.
  assert.deepEqual(earlierReleases(tags, ["v2.0.0"]), ["v1.4.0", "v1.3.0"]);
  assert.deepEqual(earlierReleases(["v2-notes", "v1.0.0-rc.1"], []), []);
});

test("starts the tested services a Compose file defines", () => {
  const compose = readFileSync(
    new URL("../deploy/compose.yaml", import.meta.url),
    "utf8",
  );
  assert.deepEqual(servicesOf(compose), [
    "rebroid",
    "display-sidecar",
    "firewall-agent",
    "stream-relay",
    "external-adb",
  ]);
  assert.deepEqual(
    servicesOf(
      "services:\n  rebroid:\n    image: a\nvolumes:\n  stream-relay:\n",
    ),
    ["rebroid"],
  );
});

test("finds a stack by its containers, networks, volumes or label", () => {
  const nothing = { containers: [], networks: [], volumes: [], managed: [] };
  assert.deepEqual(
    rebroidResources({
      ...nothing,
      containers: ["buildx_buildkit_builder0 moby/buildkit:latest"],
      networks: ["bridge", "host"],
      volumes: ["postgres-data"],
    }),
    [],
  );
  assert.deepEqual(
    rebroidResources({
      containers: ["console ghcr.io/maeek/rebroid/app:latest"],
      networks: ["rebroid-platform"],
      // `docker compose down` leaves these behind.
      volumes: ["deploy_orchestrator-data", "deploy_orchestrator-test-keys"],
      managed: ["device-1"],
    }),
    [
      "console ghcr.io/maeek/rebroid/app:latest",
      "rebroid-platform",
      "deploy_orchestrator-data",
      "deploy_orchestrator-test-keys",
      "device-1",
    ],
  );
});

test("names the settings an upgrade lost", () => {
  assert.deepEqual(lostSettings({ ...changedSettings, services: {} }), []);
  assert.deepEqual(
    lostSettings({ ...changedSettings, maxApkUploadSizeMb: 512 }),
    ["maxApkUploadSizeMb"],
  );
});

test("keeps the newest value of a cookie", () => {
  const jar = new Map();
  storeCookies(jar, ["a=1; Path=/; HttpOnly", "b=x=y; Secure"]);
  storeCookies(jar, ["a=2"]);
  storeCookies(jar);
  assert.deepEqual(
    [...jar],
    [
      ["a", "2"],
      ["b", "x=y"],
    ],
  );
});

const dryRun = (from) =>
  spawnSync(
    process.execPath,
    [
      fileURLToPath(new URL("release-upgrade.mjs", import.meta.url)),
      "--dry-run",
      "--from",
      from,
    ],
    {
      encoding: "utf8",
      // An engine that cannot run: a dry run must not need one.
      env: { ...process.env, CONTAINER_ENGINE: "/nonexistent" },
    },
  );

// A shallow checkout has no tags.
const release = "v0.8.0";
const hasRelease =
  spawnSync("git", ["cat-file", "-e", `${release}:deploy/compose.yaml`], {
    cwd: import.meta.dirname,
  }).status === 0;

test("a dry run prints every step and runs none", { skip: !hasRelease }, () => {
  const { status, stdout } = dryRun(release);
  assert.equal(status, 0);
  const steps = stdout.split("\n");
  const position = (pattern) => steps.findIndex((step) => pattern.test(step));
  const order = [
    /\/nonexistent volume ls/,
    /IMAGE_TAG=v0\.8\.0 .* pull rebroid/,
    /IMAGE_TAG=v0\.8\.0 .* up /,
    /IMAGE_TAG=v0\.8\.0 .* stop$/,
    /IMAGE_TAG=latest .* up /,
    /IMAGE_TAG=latest .* down --volumes/,
    /IMAGE_TAG=v0\.8\.0 .* down --volumes/,
  ].map(position);
  assert.ok(!order.includes(-1), stdout);
  assert.deepEqual(
    order,
    order.toSorted((left, right) => left - right),
  );
});

test("takes nothing but a release tag", () => {
  const { status, stdout, stderr } = dryRun("--upload-pack=x");
  assert.equal(status, 1);
  assert.equal(stdout, "");
  assert.match(stderr, /\S/);
  assert.match(dryRun("HEAD").stderr, /not a release tag/);
});
