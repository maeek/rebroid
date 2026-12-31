import { test, vi } from "vitest";
import assert from "node:assert/strict";
import { ScrcpyControlDispatchError } from "./scrcpy-control-dispatch-error";
import {
  confirmScrcpyControlWrite,
  ScrcpyControlQueue,
} from "./scrcpy-control-queue";

test("a queued command resolves only after it is written", async () => {
  const queue = new ScrcpyControlQueue();
  const command = Buffer.from([1]);
  let dispatched = false;
  const delivery = queue.enqueue("session", [command]).then(() => {
    dispatched = true;
  });
  await Promise.resolve();
  assert.equal(dispatched, false);
  let confirm!: (value: true) => void;
  const dispatch = new Promise<true>((resolve) => {
    confirm = resolve;
  });
  assert.equal(
    queue.flush("session", (payloads) => {
      assert.deepEqual(payloads, [command]);
      return dispatch;
    }),
    1,
  );
  await Promise.resolve();
  assert.equal(dispatched, false);
  confirm(true);
  await delivery;
  assert.equal(dispatched, true);
});

test("a command that expires before reconnect is never replayed", async (t) => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  const queue = new ScrcpyControlQueue();
  const expired = assert.rejects(
    queue.enqueue("session", [Buffer.from([1])]),
    /did not reconnect in time/,
  );
  vi.advanceTimersByTime(3_000);
  await expired;
  assert.equal(
    queue.flush("session", () => assert.fail("replayed expired input")),
    0,
  );
});

test("reconnect hands off the original dispatch deadline", async (t) => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  const queue = new ScrcpyControlQueue();
  const deadline = Date.now() + 3_000;
  const queued = queue.enqueue("session", [Buffer.from([1])]);
  vi.advanceTimersByTime(2_900);
  queue.flush("session", (_payloads, expiresAt) => {
    assert.equal(expiresAt, deadline);
    assert.equal(expiresAt - Date.now(), 100);
    return Promise.resolve(true);
  });
  await queued;
});

test("a submitted write without timely confirmation reports an unknown outcome once", (t) => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  let confirm!: () => void;
  const complete = vi.fn<(error?: Error | null) => void>();
  confirmScrcpyControlWrite(
    Date.now() + 100,
    (written) => {
      confirm = written;
    },
    complete,
  );
  vi.advanceTimersByTime(99);
  assert.equal(complete.mock.calls.length, 0);
  vi.advanceTimersByTime(1);
  assert.equal(complete.mock.calls.length, 1);
  const error = complete.mock.calls[0]?.[0];
  assert.ok(error instanceof ScrcpyControlDispatchError);
  assert.equal(error.code, "control_outcome_unknown");
  confirm();
  assert.equal(complete.mock.calls.length, 1);
});
