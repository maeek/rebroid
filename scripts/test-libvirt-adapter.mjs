#!/usr/bin/env node
// Runs the libvirt adapter integration suite (packages/libvirt-adapter, files
// named *.integration.ts) against libvirtd in a container:
//
//   pnpm test:libvirt-adapter [--no-build] [--remove-image]
//
// The suite uses the daemon image that packages/libvirt-rpc builds from its
// pinned libvirt release, under the same tag, so both suites share it.
// CONTAINER_ENGINE picks the engine (docker or podman). The image is built when
// it is missing; --no-build requires it to exist already (CI builds it with a
// layer cache), and --remove-image removes it afterwards. Each test starts its
// own containers and removes them.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { resolveContainerEngine } from "./container-engine.mjs";

const root = join(import.meta.dirname, "..");
const release = JSON.parse(
  readFileSync(join(root, "packages/libvirt-rpc/libvirt-release.json"), "utf8"),
);
const engine = resolveContainerEngine();
const image = `localhost/rebroid/libvirt-rpc-daemon:${release.version}`;

const step = (command, args, env = process.env) => {
  const result = spawnSync(command, args, { cwd: root, env, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
};

const present =
  spawnSync(engine, ["image", "inspect", "--format", "{{.Id}}", image], {
    stdio: "ignore",
  }).status === 0;
if (!present) {
  if (process.argv.includes("--no-build")) {
    console.error(`${image} is missing and --no-build was given.`);
    process.exit(1);
  }
  step(engine, [
    "build",
    "--tag",
    image,
    "--build-arg",
    `LIBVIRT_VERSION=${release.version}`,
    "--build-arg",
    `LIBVIRT_URL=${release.url}`,
    "--build-arg",
    `LIBVIRT_SHA256=${release.sha256}`,
    join(root, "packages/libvirt-rpc/integration"),
  ]);
}
try {
  step("pnpm", ["--filter", "@rebroid/libvirt-adapter", "test:libvirt-integration"], {
    ...process.env,
    LIBVIRT_TEST_CONTAINER_ENGINE: engine,
    LIBVIRT_TEST_DAEMON_IMAGE: image,
  });
} finally {
  if (process.argv.includes("--remove-image")) {
    spawnSync(engine, ["rmi", image], { stdio: "inherit" });
  }
}
