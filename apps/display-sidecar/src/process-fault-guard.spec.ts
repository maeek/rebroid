import { test } from "vitest";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { builtFrom } from "../../../test/built";
import { ProcessFaultGuard } from "./process-fault-guard";

const runNode = async (source: string) =>
  spawnSync(process.execPath, ["-e", source], {
    encoding: "utf8",
    timeout: 10_000,
    env: {
      ...process.env,
      GUARD_MODULE: await builtFrom(
        "apps/display-sidecar/src/process-fault-guard.ts",
      ),
    },
  });

test("a fault escaping one callback leaves the process serving", async () => {
  const result = await runNode(`
    const { ProcessFaultGuard } = require(process.env.GUARD_MODULE);
    new ProcessFaultGuard().install();
    setTimeout(() => { throw new Error("session callback failed"); });
    setTimeout(() => Promise.reject(new Error("forgotten promise")));
    setTimeout(() => { process.stdout.write("still serving"); process.exit(0); }, 50);
  `);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "still serving");
  assert.match(
    result.stderr,
    /uncaught exception: Error: session callback failed/,
  );
  assert.match(result.stderr, /unhandled rejection: Error: forgotten promise/);
});

test("a burst of faults shuts the process down so it restarts", async () => {
  let now = 0;
  const exits: number[] = [];
  let shutdowns = 0;
  const guard = new ProcessFaultGuard({
    maxFaults: 3,
    windowMs: 1_000,
    now: () => now,
    log: () => {},
    shutdown: async () => {
      shutdowns++;
    },
    exit: (code) => exits.push(code),
  });

  guard.fault("uncaught exception", new Error("one"));
  now = 1_500;
  guard.fault("uncaught exception", new Error("two"));
  guard.fault("unhandled rejection", new Error("three"));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(shutdowns, 0, "faults outside the window are forgotten");

  guard.fault("uncaught exception", new Error("four"));
  guard.fault("uncaught exception", new Error("five"));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(shutdowns, 1);
  assert.deepEqual(exits, [1]);
});

test("a shutdown that hangs still exits", async () => {
  const exits: number[] = [];
  const guard = new ProcessFaultGuard({
    log: () => {},
    shutdown: () => new Promise(() => {}),
    shutdownTimeoutMs: 20,
    exit: (code) => exits.push(code),
  });
  guard.fatal("bootstrap failed", new Error("listen failed"));
  guard.fatal("bootstrap failed", new Error("again"));
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.deepEqual(exits, [1]);
});

test("the watchdog kills a process whose event loop is blocked", async () => {
  const result = await runNode(`
    const { startEventLoopWatchdog } = require(process.env.GUARD_MODULE);
    startEventLoopWatchdog({ stallMs: 300, heartbeatMs: 50 });
    setTimeout(() => {
      const end = Date.now() + 5000;
      while (Date.now() < end) {}
      process.stdout.write("loop recovered");
    }, 100);
  `);
  assert.equal(result.signal, "SIGKILL");
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /event loop stalled for \d+ms/);
});

test("the watchdog lets a healthy process exit on its own", async () => {
  const result = await runNode(`
    const { startEventLoopWatchdog } = require(process.env.GUARD_MODULE);
    startEventLoopWatchdog({ stallMs: 300, heartbeatMs: 50 });
    setTimeout(() => process.stdout.write("done"), 500);
  `);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "done");
});
