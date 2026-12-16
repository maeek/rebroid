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
    // Succeeds for `build`, `image inspect` and `rmi`, fails everything else, so the
    // suite itself cannot start a daemon and fails.
    writeFileSync(
      engine,
      `#!/bin/sh\necho "$@" >> "${log}"\ncase "$1" in build|image|rmi) exit 0;; esac\nexit 1\n`,
    );
    chmodSync(engine, 0o755);
  });

  after(() => rmSync(scratch, { recursive: true, force: true }));

  const run = (...flags: string[]) => {
    // A nested `node --test` inherits the outer runner's context otherwise.
    const { NODE_TEST_CONTEXT: _context, ...env } = process.env;
    writeFileSync(log, "");
    const result = spawnSync(
      process.execPath,
      [join(root, "scripts/integration.mts"), ...flags],
      {
        cwd: root,
        env: { ...env, CONTAINER_ENGINE: engine },
        encoding: "utf8",
      },
    );
    return {
      status: result.status,
      calls: readFileSync(log, "utf8").split("\n").filter(Boolean),
    };
  };

  it("removes only a run-private image with --remove-image, even when the suite fails", () => {
    const { status, calls } = run("--remove-image");
    assert.notEqual(status, 0, "the suite should fail");
    const built = calls.find((call) => call.startsWith("build "));
    const removed = calls.filter((call) => call.startsWith("rmi "));
    assert.ok(built, `engine calls: ${calls.join(" | ")}`);
    assert.equal(removed.length, 1, `engine calls: ${calls.join(" | ")}`);
    const tag = removed[0].slice("rmi ".length);
    assert.match(
      tag,
      /^localhost\/rebroid\/libvirt-rpc-daemon:.+-run-[0-9a-f]+$/,
    );
    assert.ok(built.includes(`--tag ${tag}`), "removes the tag it built");
  });

  it("never removes a pre-built shared image", () => {
    const { status, calls } = run("--no-build", "--remove-image");
    assert.notEqual(status, 0, "the suite should fail");
    assert.deepEqual(
      calls.filter((call) => call.startsWith("rmi ")),
      [],
    );
  });
});
