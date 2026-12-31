import { describe, it, beforeAll, afterAll, vi } from "vitest";
import { shortenDelays } from "../../../test/shorten-timers";
import { strict as assert } from "node:assert";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connect, createServer, type AddressInfo } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { hostIdOf } from "@rebroid/agent-protocol";
import { obtainIdentity } from "./identity";
import { readIdentity, readPendingKey } from "./identity-file";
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

  /** An address of the orchestrator that nothing answers until `open`. */
  const closedAddress = async () => {
    const door = createServer((near) => {
      const far = connect(orchestrator.port, "127.0.0.1");
      near.pipe(far).pipe(near);
      near.on("error", () => far.destroy());
      far.on("error", () => near.destroy());
    });
    const listen = (port: number) =>
      new Promise<void>((resolve) =>
        door.listen(port, "127.0.0.1", () => resolve()),
      );
    await listen(0);
    const { port } = door.address() as AddressInfo;
    const close = () => new Promise((resolve) => door.close(resolve));
    await close();
    return {
      address: `http://127.0.0.1:${port}`,
      open: () => listen(port),
      close,
    };
  };

  it("enrols again when Rebroid cannot be reached at first", async () => {
    shortenDelays();
    const { log, lines } = memoryLog();
    const dir = await stateDir();
    const identity = await obtainIdentity(
      { stateDir: dir, token: orchestrator.token() },
      log,
      never,
    );
    const { address, open, close } = await closedAddress();
    const token = orchestrator.token(address);
    const obtaining = obtainIdentity({ stateDir: dir, token }, log, never);
    while (lines.length < 2) await delay(10);
    await open();
    const next = await obtaining;
    await close();
    assert.notEqual(next?.certificate, identity?.certificate);
    assert.equal(next?.address, address);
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

  it("uses a token with the key the last process used", async () => {
    const { log, lines } = memoryLog();
    const dir = await stateDir();
    const { address, open, close } = await closedAddress();
    const token = orchestrator.token(address);
    const stop = new AbortController();
    const stopped = obtainIdentity({ stateDir: dir, token }, log, stop.signal);
    while (lines.length < 1) await delay(10);
    stop.abort();
    await assert.rejects(stopped, { name: "AbortError" });
    const pending = await readPendingKey(dir);

    await open();
    const identity = await obtainIdentity({ stateDir: dir, token }, log, never);
    await close();
    assert.ok(identity);
    assert.equal(identity.privateKey, pending?.privateKey);
    assert.equal(await readPendingKey(dir), null);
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
