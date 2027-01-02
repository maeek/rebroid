#!/usr/bin/env node
// Runs the console integration suite (packages/libvirt-adapter, files
// named *.console-integration.ts) against libvirtd with the QEMU driver, in two
// containers:
//
//   pnpm test:console-integration [--no-build] [--remove-images] [--capture-fixtures] [-- Vitest arguments]
//
// The daemon container runs libvirtd (the pinned release, QEMU driver), QEMU with
// TCG (no KVM), sshd and a tiny guest. The runner container runs Vitest from the
// adapter's workspace; it shares the daemon's network and its /var/run/libvirt
// and /var/lib/libvirt/qemu volumes, as the deployment mounts them (Unix sockets
// cannot cross the podman VM boundary through a bind mount).
// CONTAINER_ENGINE picks the engine (docker or podman). The daemon image is built
// when it is missing (--no-build requires it; CI builds it with a layer cache);
// the runner image is rebuilt every run, which is fast once its dependency layer
// is cached. CONSOLE_HARNESS_DAEMON_IMAGE and CONSOLE_HARNESS_RUNNER_IMAGE
// replace the tags. --capture-fixtures records QEMU's framebuffer updates into
// packages/rfb/fixtures/qemu. Every container, volume and key this starts is
// removed afterwards.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveContainerEngine } from "./container-engine.mjs";

const root = join(import.meta.dirname, "..");
const harnessDir = join(root, "packages/libvirt-adapter/integration/console");
const release = JSON.parse(
  readFileSync(join(root, "packages/libvirt-rpc/libvirt-release.json"), "utf8"),
);
const engine = resolveContainerEngine();
const daemonImage =
  process.env.CONSOLE_HARNESS_DAEMON_IMAGE ||
  `localhost/rebroid/console-harness-daemon:${release.version}`;
const runnerImage =
  process.env.CONSOLE_HARNESS_RUNNER_IMAGE ||
  "localhost/rebroid/console-harness-runner:local";

const argv = process.argv.slice(2);
const separator = argv.indexOf("--");
const options = separator === -1 ? argv : argv.slice(0, separator);
const testArguments = separator === -1 ? [] : argv.slice(separator + 1);
const flag = (name) => options.includes(name);

const run = (args, settings = {}) =>
  spawnSync(engine, args, { cwd: root, stdio: "inherit", ...settings });
const step = (args) => {
  const result = run(args);
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
};
const quiet = (args) =>
  spawnSync(engine, args, { cwd: root, stdio: "ignore" }).status === 0;

const id = randomBytes(4).toString("hex");
const daemon = `rebroid-console-it-${id}-daemon`;
const runner = `rebroid-console-it-${id}-runner`;
const volumes = [`${daemon}-run`, `${daemon}-qemu`];
const keyDir = mkdtempSync(join(tmpdir(), "rebroid-console-it-"));

const cleanup = () => {
  // Podman would wait for each to stop. Only it knows `rm --time`.
  spawnSync(engine, ["kill", runner, daemon], { stdio: "ignore" });
  spawnSync(engine, ["rm", "--force", runner, daemon], { stdio: "ignore" });
  spawnSync(engine, ["volume", "rm", "--force", ...volumes], {
    stdio: "ignore",
  });
  rmSync(keyDir, { recursive: true, force: true });
};
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    cleanup();
    process.exit(130);
  });
}

if (!quiet(["image", "inspect", "--format", "{{.Id}}", daemonImage])) {
  if (flag("--no-build")) {
    console.error(`${daemonImage} is missing and --no-build was given.`);
    process.exit(1);
  }
  step([
    "build",
    "--file",
    join(harnessDir, "daemon.Dockerfile"),
    "--tag",
    daemonImage,
    "--build-arg",
    `LIBVIRT_VERSION=${release.version}`,
    "--build-arg",
    `LIBVIRT_URL=${release.url}`,
    "--build-arg",
    `LIBVIRT_SHA256=${release.sha256}`,
    harnessDir,
  ]);
}
step([
  "build",
  "--file",
  join(harnessDir, "runner.Dockerfile"),
  "--tag",
  runnerImage,
  root,
]);

let status = 1;
try {
  // The runner's SSH key: the public half goes to the daemon's root account.
  const keyFile = join(keyDir, "id_ed25519");
  const keygen = spawnSync(
    "ssh-keygen",
    ["-q", "-t", "ed25519", "-N", "", "-C", "console-it", "-f", keyFile],
    { stdio: "inherit" },
  );
  if (keygen.status !== 0) throw new Error("ssh-keygen failed");
  const publicKey = readFileSync(`${keyFile}.pub`, "utf8").trim();

  step([
    "run",
    "--detach",
    // An init process reaps QEMU: without one libvirtd is PID 1, a killed QEMU
    // stays a zombie and destroying a machine takes 40 s and fails.
    "--init",
    "--name",
    daemon,
    "--env",
    `CONSOLE_SSH_AUTHORIZED_KEY=${publicKey}`,
    "--volume",
    `${volumes[0]}:/var/run/libvirt`,
    "--volume",
    `${volumes[1]}:/var/lib/libvirt/qemu`,
    daemonImage,
  ]);

  let ready = false;
  for (let attempt = 0; attempt < 120 && !ready; attempt += 1) {
    ready = quiet(["exec", daemon, "virsh", "--connect", "qemu:///system", "version"]);
    if (!ready) spawnSync("sleep", ["0.5"]);
  }
  if (!ready) {
    run(["logs", daemon]);
    throw new Error("libvirtd did not become ready");
  }

  // libvirt probes QEMU on first use, which takes tens of seconds under TCG
  // and would run into the adapter's call deadlines; probe before the tests.
  if (
    !quiet([
      "exec",
      daemon,
      "virsh",
      "--connect",
      "qemu:///system",
      "domcapabilities",
      "--virttype",
      "qemu",
      "--arch",
      "x86_64",
      "--machine",
      "q35",
    ])
  ) {
    run(["logs", daemon]);
    throw new Error("libvirt could not probe QEMU");
  }

  const capture = flag("--capture-fixtures");
  const captureDir = join(root, "packages/rfb/fixtures/qemu");
  if (capture) mkdirSync(captureDir, { recursive: true });
  status =
    run([
      "run",
      "--rm",
      "--name",
      runner,
      "--network",
      `container:${daemon}`,
      // The rights of an agent (enrolment-command.ts), so that one that the
      // consoles need and it lacks is found here.
      "--cap-drop=ALL",
      ...["DAC_OVERRIDE", "FOWNER", "SETUID", "SETGID", "KILL"].map(
        (name) => `--cap-add=${name}`,
      ),
      "--security-opt=no-new-privileges:true",
      "--volume",
      `${volumes[0]}:/var/run/libvirt`,
      "--volume",
      `${volumes[1]}:/var/lib/libvirt/qemu:ro`,
      "--volume",
      `${keyDir}:/run/console-ssh:ro`,
      ...(capture
        ? ["--volume", `${captureDir}:/capture`, "--env", "CONSOLE_CAPTURE_DIR=/capture"]
        : []),
      "--env",
      "CONSOLE_HARNESS_SOCKET_DIR=/var/run/libvirt",
      "--env",
      "CONSOLE_HARNESS_QEMU_DIR=/var/lib/libvirt/qemu",
      runnerImage,
      "pnpm",
      "test:console-integration",
      ...testArguments,
    ]).status ?? 1;
  if (status !== 0) run(["logs", "--tail", "60", daemon]);
} finally {
  cleanup();
  if (flag("--remove-images")) {
    spawnSync(engine, ["rmi", runnerImage, daemonImage], { stdio: "inherit" });
  }
}
process.exit(status);
