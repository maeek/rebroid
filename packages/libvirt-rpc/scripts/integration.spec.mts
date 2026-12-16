import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

describe("integration runner", () => {
  let scratch: string;
  let engine: string;
  let log: string;

  before(() => {
    scratch = mkdtempSync(join(tmpdir(), "libvirt-rpc-engine-"));
    log = join(scratch, "calls.log");
    engine = join(scratch, "engine");
    // Succeeds for `image inspect` and `rmi`, fails everything else, so the
    // suite itself cannot start a daemon and fails.
    writeFileSync(
      engine,
      `#!/bin/sh\necho "$@" >> "${log}"\ncase "$1" in image|rmi) exit 0;; esac\nexit 1\n`,
    );
    chmodSync(engine, 0o755);
  });

  after(() => rmSync(scratch, { recursive: true, force: true }));

  it("removes the image with --remove-image even when the suite fails", () => {
    // A nested `node --test` inherits the outer runner's context otherwise.
    const { NODE_TEST_CONTEXT: _context, ...env } = process.env;
    const result = spawnSync(
      process.execPath,
      [join(root, "scripts/integration.mts"), "--no-build", "--remove-image"],
      {
        cwd: root,
        env: { ...env, CONTAINER_ENGINE: engine },
        encoding: "utf8",
      },
    );
    assert.notEqual(result.status, 0, "the suite should fail");
    const calls = readFileSync(log, "utf8").split("\n");
    assert.ok(
      calls.some((call) => call.startsWith("rmi ")),
      `engine calls: ${calls.join(" | ")}`,
    );
  });
});
