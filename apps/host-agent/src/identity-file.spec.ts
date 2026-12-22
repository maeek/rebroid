import { strict as assert } from "node:assert";
import { chmod, mkdtemp, readdir, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { readIdentity, writeIdentity } from "./identity-file";

const identity = (address: string) => ({
  certificate: "certificate",
  ca: "ca",
  privateKey: "private key",
  address,
  tokenHash: "hash",
});
const stateDir = async () =>
  join(await mkdtemp(join(tmpdir(), "rebroid-agent-")), "state");
const modeOf = async (path: string) => (await stat(path)).mode & 0o777;

describe("the identity file", () => {
  it("is null before it was written, and then what was written last", async () => {
    const dir = await stateDir();
    assert.equal(await readIdentity(dir), null);
    await writeIdentity(dir, identity("first:1"));
    await writeIdentity(dir, identity("second:2"));
    assert.deepEqual(await readIdentity(dir), identity("second:2"));
    assert.deepEqual(await readdir(dir), ["identity.json"]);
  });

  it("is readable only by its owner, whatever was there before", async () => {
    const dir = await stateDir();
    await writeIdentity(dir, identity("a:1"));
    await chmod(dir, 0o755);
    await writeFile(join(dir, "identity.json.new"), "cut off", { mode: 0o644 });
    await writeIdentity(dir, identity("b:2"));
    assert.equal(await modeOf(dir), 0o700);
    assert.equal(await modeOf(join(dir, "identity.json")), 0o600);
  });

  it("does not repeat a damaged file in its error", async () => {
    const dir = await stateDir();
    await writeIdentity(dir, identity("a:1"));
    await writeFile(join(dir, "identity.json"), '{"privateKey":"s3cret"');
    await assert.rejects(
      readIdentity(dir),
      (error: Error) =>
        /not what this agent stored/.test(error.message) &&
        !String(error.stack).includes("s3cret"),
    );
  });
});
