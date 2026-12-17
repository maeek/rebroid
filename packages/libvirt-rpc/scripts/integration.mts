// Runs the integration suite (src/integration/*.integration.ts, compiled to
// test-dist/) against libvirtd in a container built from the pinned release:
//
//   pnpm --filter @rebroid/libvirt-rpc test:integration
//
// CONTAINER_ENGINE picks docker or podman (default: docker if installed). The
// image is tagged localhost/rebroid/libvirt-rpc-daemon:<version> and kept so
// later runs reuse it; each suite file removes the container it started.
// Pass --no-build to use an image built beforehand under that tag (CI builds
// it with a layer cache). Pass --remove-image to build under a tag private to
// this run and remove that image afterwards: a shared or pre-existing image is
// never removed, so parallel runs do not break each other.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readPin } from "./libvirt-release.mts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const release = readPin(root);
const engine =
  process.env.CONTAINER_ENGINE ||
  (spawnSync("docker", ["--version"], { stdio: "ignore" }).error
    ? "podman"
    : "docker");
const sharedImage = `localhost/rebroid/libvirt-rpc-daemon:${release.version}`;
const noBuild = process.argv.includes("--no-build");
const removeImage = process.argv.includes("--remove-image");
// Only an image this run builds under its own tag is ever removed.
const privateImage = removeImage && !noBuild;
const image = privateImage
  ? `${sharedImage}-run-${randomBytes(4).toString("hex")}`
  : sharedImage;

const step = (command: string, args: string[], env = process.env): void => {
  const result = spawnSync(command, args, { cwd: root, env, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${command} exited with ${result.status ?? result.signal}`);
  }
};

if (noBuild) {
  step(engine, ["image", "inspect", "--format", "{{.Id}}", image]);
} else {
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
    join(root, "integration"),
  ]);
}

try {
  step(
    process.execPath,
    [
      "--test",
      "--test-concurrency=1",
      "--test-timeout=120000",
      "test-dist/**/*.integration.js",
    ],
    {
      ...process.env,
      LIBVIRT_RPC_CONTAINER_ENGINE: engine,
      LIBVIRT_RPC_DAEMON_IMAGE: image,
      LIBVIRT_RPC_DAEMON_VERSION: release.version,
    },
  );
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  if (privateImage) {
    spawnSync(engine, ["rmi", image], { stdio: "inherit" });
  }
}
