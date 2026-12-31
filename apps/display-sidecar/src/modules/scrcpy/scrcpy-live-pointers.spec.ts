import { test } from "vitest";
import assert from "node:assert/strict";
import type { TouchControlPayload } from "../shared/display-control.types";
import { ScrcpyControlCodec } from "./scrcpy-control-codec";
import { ScrcpyLivePointers } from "./scrcpy-live-pointers";

test("scroll uses the scrcpy position and signed fixed-point axis layout", () => {
  const codec = new ScrcpyControlCodec();
  const payload = codec.scrollEventPayload({
    x: 100,
    y: 20,
    videoWidth: 80,
    videoHeight: 120,
    horizontal: 0.5,
    vertical: -16,
  });
  assert.equal(
    payload.toString("hex"),
    "030000004f00000014005000780400800000000000",
  );
});

test("live contacts belong to their connection and release at the current frame size", async () => {
  const codec = new ScrcpyControlCodec();
  const written: Array<{
    phase: number;
    id: bigint;
    width: number;
    release: boolean;
  }> = [];
  let size = { width: 100, height: 200 };
  const pointers = new ScrcpyLivePointers(
    (event, release) => {
      const payload = codec.touchEventPayloads(event)?.[0];
      assert.ok(payload);
      written.push({
        phase: payload[1]!,
        id: payload.readBigInt64BE(2),
        width: payload.readUInt16BE(18),
        release,
      });
      return true;
    },
    () => size,
  );
  const first = new AbortController();
  const replacement = new AbortController();
  const send = (
    pointerId: number,
    eventType: TouchControlPayload["eventType"],
    connection = first.signal,
  ) =>
    pointers.dispatch(
      {
        action: "pointer",
        pointerId,
        eventType,
        videoWidth: 100,
        videoHeight: 200,
        x: 25,
        y: 50,
      },
      connection,
    );
  assert.equal(await send(2, "down"), true);
  assert.equal(await send(5, "down"), true);
  assert.equal(await send(8, "down"), false);
  assert.equal(await send(2, "move", replacement.signal), false);
  size = { width: 200, height: 100 };
  first.abort();
  assert.equal(await send(5, "move"), false);
  assert.equal(await send(2, "up", replacement.signal), false);
  assert.equal(await send(8, "down", replacement.signal), true);
  assert.deepEqual(written, [
    { phase: 0, id: 2n, width: 100, release: false },
    { phase: 0, id: 5n, width: 100, release: false },
    { phase: 1, id: 2n, width: 200, release: true },
    { phase: 1, id: 5n, width: 200, release: true },
    { phase: 0, id: 8n, width: 100, release: false },
  ]);
});

test("a mouse hovers, presses secondary and releases as an scrcpy mouse", async () => {
  const codec = new ScrcpyControlCodec();
  const written: Array<{
    action: number;
    id: bigint;
    pressure: number;
    actionButton: number;
    buttons: number;
  }> = [];
  const pointers = new ScrcpyLivePointers(
    (event) => {
      const payload = codec.touchEventPayloads(event)?.[0];
      assert.ok(payload);
      written.push({
        action: payload[1]!,
        id: payload.readBigInt64BE(2),
        pressure: payload.readUInt16BE(22),
        actionButton: payload.readInt32BE(24),
        buttons: payload.readInt32BE(28),
      });
      return true;
    },
    () => ({ width: 1920, height: 1080 }),
  );
  const connection = new AbortController().signal;
  const mouse = (
    eventType: TouchControlPayload["eventType"],
    buttons: number,
    pointerId = 4,
  ) =>
    pointers.dispatch(
      {
        action: "pointer",
        pointerType: "mouse",
        pointerId,
        eventType,
        buttons,
        actionButton: 2,
        videoWidth: 1920,
        videoHeight: 1080,
        x: 300,
        y: 200,
      },
      connection,
    );
  assert.equal(await mouse("move", 0, 3), true);
  assert.equal(await mouse("down", 2), true);
  assert.equal(await mouse("move", 0, 3), false);
  assert.equal(await mouse("move", 2), true);
  assert.equal(await mouse("up", 0), true);
  assert.equal(await mouse("move", 0, 6), true);
  assert.deepEqual(written, [
    { action: 7, id: -1n, pressure: 0, actionButton: 0, buttons: 0 },
    { action: 0, id: -1n, pressure: 0xffff, actionButton: 2, buttons: 2 },
    { action: 2, id: -1n, pressure: 0xffff, actionButton: 0, buttons: 2 },
    { action: 1, id: -1n, pressure: 0, actionButton: 2, buttons: 0 },
    { action: 7, id: -1n, pressure: 0, actionButton: 0, buttons: 0 },
  ]);
});

test("touch contacts keep the finger encoding and never hover", async () => {
  const codec = new ScrcpyControlCodec();
  const writes: Buffer[] = [];
  const pointers = new ScrcpyLivePointers(
    (event) => {
      writes.push(codec.touchEventPayloads(event)![0]);
      return true;
    },
    () => ({ width: 100, height: 200 }),
  );
  const connection = new AbortController().signal;
  const touch = {
    action: "pointer",
    pointerId: 2,
    x: 5,
    y: 6,
    videoWidth: 100,
    videoHeight: 200,
  } as const;
  assert.equal(
    await pointers.dispatch({ ...touch, eventType: "move" }, connection),
    false,
  );
  assert.equal(
    await pointers.dispatch({ ...touch, eventType: "down" }, connection),
    true,
  );
  assert.equal(writes.length, 1);
  assert.equal(writes[0].readBigInt64BE(2), 2n);
  assert.equal(writes[0].readInt32BE(24), 0);
  assert.equal(writes[0].readInt32BE(28), 0);
});
