import { test } from "vitest";
import assert from "node:assert/strict";
import { ProcessFaultGuard } from "./process-fault-guard";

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
