import { describe, it, beforeAll, afterAll, vi } from "vitest";
import { shortenDelays } from "../../../test/shorten-timers";
import { strict as assert } from "node:assert";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { hostIdOf } from "@rebroid/agent-protocol";
import { obtainIdentity } from "./identity";
import { readIdentity } from "./identity-file";
import { memoryLog, startOrchestrator } from "./testing/orchestrator";

const never = new AbortController().signal;

describe("obtainIdentity", () => {
  let orchestrator: Awaited<ReturnType<typeof startOrchestrator>>;
  beforeAll(async () => {
    orchestrator = await startOrchestrator("host-1");
  });
  afterAll(() => orchestrator.close());

  const stateDir = () => mkdtemp(join(tmpdir(), "rebroid-agent-"));

  it("has none without a token", async () => {
    const { log } = memoryLog();
    const dir = await stateDir();
    assert.equal(
      await obtainIdentity({ stateDir: dir, token: undefined }, log, never),
      null,
    );
  });

  it("enrols once per token and stores the identity", async () => {
    const { log, lines } = memoryLog();
    const dir = await stateDir();
    const token = orchestrator.token();
    const identity = await obtainIdentity({ stateDir: dir, token }, log, never);
    assert.ok(identity);
    assert.equal(hostIdOf(identity.certificate), "host-1");
    assert.deepEqual(await readIdentity(dir), identity);
    // A restart passes the same token, which is spent.
    const again = await obtainIdentity({ stateDir: dir, token }, log, never);
    assert.deepEqual(again, identity);
    assert.equal(lines.length, 1);

    const next = await obtainIdentity(
      { stateDir: dir, token: orchestrator.token() },
      log,
      never,
    );
    assert.notEqual(next?.privateKey, identity.privateKey);
    assert.deepEqual(await readIdentity(dir), next);
  });

  it("keeps the stored identity when a new token is refused", async () => {
    const { log, lines } = memoryLog();
    const dir = await stateDir();
    const identity = await obtainIdentity(
      { stateDir: dir, token: orchestrator.token() },
      log,
      never,
    );
    const replaced = orchestrator.token();
    orchestrator.token();
    for (const token of [replaced, "x"]) {
      assert.deepEqual(
        await obtainIdentity({ stateDir: dir, token }, log, never),
        identity,
      );
    }
    assert.deepEqual(await readIdentity(dir), identity);
    assert.ok(!lines.join().includes(replaced));
  });

  it("goes back to the stored identity when Rebroid stays away", async () => {
    shortenDelays();
    const { log, lines } = memoryLog();
    const dir = await stateDir();
    const identity = await obtainIdentity(
      { stateDir: dir, token: orchestrator.token() },
      log,
      never,
    );
    const startedAt = Date.now();
    vi.spyOn(Date, "now").mockImplementation(
      () => startedAt + (lines.length - 1) * 70_000,
    );
    const token = orchestrator.token("http://127.0.0.1:1");
    assert.deepEqual(
      await obtainIdentity({ stateDir: dir, token }, log, never),
      identity,
    );
    assert.equal(lines.length, 4);
  });

  it("tries again without a stored identity until it is stopped", async () => {
    shortenDelays();
    const { log, lines } = memoryLog();
    const stop = new AbortController();
    const obtaining = obtainIdentity(
      {
        stateDir: await stateDir(),
        token: orchestrator.token("http://127.0.0.1:1"),
      },
      log,
      stop.signal,
    );
    while (lines.length < 3) await delay(5);
    stop.abort();
    await assert.rejects(obtaining, { name: "AbortError" });
  });
});
