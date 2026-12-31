import { test, vi } from "vitest";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import type { WebSocket } from "ws";
import { CLOSE_GRACE_MS } from "./relay-bytes";
import { relayMessages } from "./relay-messages";

/** One end whose sends finish only when the test says so. */
class SlowSocket extends EventEmitter {
  bufferedAmount = 0;
  paused = true;
  terminated = false;
  readonly sent: unknown[] = [];
  readonly closedWith: number[] = [];
  private sentCallback: (() => void) | undefined;

  send(data: Buffer, { binary }: { binary: boolean }, sent: () => void) {
    this.sent.push([data.toString(), binary]);
    this.bufferedAmount = data.byteLength;
    this.sentCallback = sent;
  }
  flush() {
    this.bufferedAmount = 0;
    this.sentCallback?.();
  }
  pause() {
    this.paused = true;
  }
  resume() {
    this.paused = false;
  }
  close(code: number) {
    this.closedWith.push(code);
  }
  terminate() {
    this.terminated = true;
  }
}

const relayed = () => {
  const caller = new SlowSocket();
  const workspace = new SlowSocket();
  let closed = 0;
  relayMessages(
    caller as unknown as WebSocket,
    workspace as unknown as WebSocket,
    () => (closed += 1),
  );
  return { caller, workspace, closed: () => closed };
};

test("a slow reader pauses the source until its message is sent", () => {
  const { caller, workspace } = relayed();
  assert.equal(workspace.paused, false);

  workspace.emit("message", Buffer.from("picture"), true);
  assert.deepEqual(caller.sent, [["picture", true]]);
  assert.equal(workspace.paused, true);
  assert.equal(caller.paused, false);

  caller.flush();
  assert.equal(workspace.paused, false);
});

for (const [code, passedOn] of [
  [1000, 1000],
  [4001, 4001],
  [1005, 1000],
  [1006, 1011],
]) {
  test(`closes the other end with ${passedOn} after ${code}`, (t) => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { caller, workspace, closed } = relayed();

    workspace.emit("close", code);
    assert.deepEqual(caller.closedWith, [passedOn]);
    assert.equal(closed(), 0);

    vi.advanceTimersByTime(CLOSE_GRACE_MS);
    assert.equal(caller.terminated, true);
    caller.emit("close", 1006);
    assert.equal(closed(), 1);
  });
}
