import { test } from "vitest";
import assert from "node:assert/strict";
import {
  viewerCommands,
  type ViewerCommand,
} from "@rebroid/core/android/viewer-control";
import { ScrcpyControlCodec } from "./scrcpy-control-codec";

/*
 * Golden fixtures for the scrcpy 5.x control protocol (SCRCPY_VERSION in the
 * Dockerfile), written by hand from the wire layout in scrcpy's
 * app/src/control_msg.c rather than captured from the encoder. All integers
 * are big-endian.
 *
 *   0 INJECT_KEYCODE      type u8, action u8, keycode i32, repeat i32, metastate i32
 *   1 INJECT_TEXT         type u8, length u32, UTF-8 bytes
 *   2 INJECT_TOUCH_EVENT  type u8, action u8, pointer_id i64, x i32, y i32,
 *                         width u16, height u16, pressure u16 fixed point,
 *                         action_button i32, buttons i32
 *   3 INJECT_SCROLL_EVENT type u8, x i32, y i32, width u16, height u16,
 *                         hscroll i16 fixed point of value/16, vscroll i16, buttons i32
 *   4 BACK_OR_SCREEN_ON   type u8, action u8
 *   6 EXPAND_SETTINGS     type u8
 *   7 COLLAPSE_PANELS     type u8
 *   9 SET_CLIPBOARD       type u8, sequence u64, paste u8, length u32, UTF-8 bytes
 *  10 SET_DISPLAY_POWER   type u8, on u8
 *  11 ROTATE_DEVICE       type u8
 *  21 RESIZE_DISPLAY      type u8, width u16, height u16
 *
 * Pointer ids: -1 is the mouse, -2 a generic finger. Android motion actions:
 * DOWN 0, UP 1, MOVE 2, HOVER_MOVE 7. Buttons: primary 1, secondary 2,
 * tertiary 4.
 */

const codec = new ScrcpyControlCodec();

function hex(payloads: readonly Buffer[] | Buffer | null) {
  if (payloads === null) return null;
  const list = Buffer.isBuffer(payloads) ? [payloads] : payloads;
  return list.map((payload) => payload.toString("hex"));
}

function wire(...fields: string[]) {
  return fields.join("").replace(/\s+/g, "");
}

const FINGER = "fffffffffffffffe";
const AT_100_200 = "00000064 000000c8";
const SIZE_1080_1920 = "0438 0780";

test("viewer actions encode each command as scrcpy control messages", () => {
  const keyDownUp = (keycode: string) => [
    wire("00", "00", keycode, "00000000", "00000000"),
    wire("00", "01", keycode, "00000000", "00000000"),
  ];
  const expected: Record<ViewerCommand, string[]> = {
    back: ["0400", "0401"],
    home: keyDownUp("00000003"),
    recents: keyDownUp("000000bb"),
    power: keyDownUp("0000001a"),
    wake: ["0a01"],
    sleep: ["0a00"],
    "volume-up": keyDownUp("00000018"),
    "volume-down": keyDownUp("00000019"),
    mute: keyDownUp("000000a4"),
    rotate: ["0b"],
    "expand-settings": ["06"],
    "collapse-panels": ["07"],
  };

  for (const command of viewerCommands) {
    assert.deepEqual(
      hex(codec.viewerActionPayloads(command)),
      expected[command],
      command,
    );
  }
});

test("keyboard events encode keycodes with Android meta state", () => {
  assert.deepEqual(
    hex(
      codec.keyboardEventPayloads({
        eventType: "keydown",
        key: "a",
        code: "KeyA",
        ctrlKey: true,
      }),
    ),
    [
      wire("00", "00", "0000001d", "00000000", "00001000"),
      wire("00", "01", "0000001d", "00000000", "00001000"),
    ],
  );
  assert.deepEqual(
    hex(
      codec.keyboardEventPayloads({
        eventType: "keydown",
        key: "ArrowLeft",
        code: "ArrowLeft",
        shiftKey: true,
        altKey: true,
      }),
    ),
    [
      wire("00", "00", "00000015", "00000000", "00000003"),
      wire("00", "01", "00000015", "00000000", "00000003"),
    ],
  );
  assert.deepEqual(
    hex(
      codec.keyboardEventPayloads({
        eventType: "keydown",
        code: "Digit7",
        metaKey: true,
      }),
    ),
    [
      wire("00", "00", "0000000e", "00000000", "00001000"),
      wire("00", "01", "0000000e", "00000000", "00001000"),
    ],
  );
});

test("printable keys encode as length-prefixed UTF-8 text", () => {
  assert.deepEqual(
    hex(codec.keyboardEventPayloads({ eventType: "keydown", key: "é" })),
    [wire("01", "00000002", "c3a9")],
  );
  assert.deepEqual(
    hex(codec.keyboardEventPayloads({ eventType: "keydown", key: "🙂" })),
    [wire("01", "00000004", "f09f9982")],
  );
});

test("clipboard writes carry a zero sequence, the paste flag and UTF-8 text", () => {
  assert.deepEqual(hex(codec.clipboardPayload("ok", true)), [
    wire("09", "0000000000000000", "01", "00000002", "6f6b"),
  ]);
  assert.deepEqual(hex(codec.clipboardPayload("")), [
    wire("09", "0000000000000000", "00", "00000000"),
  ]);
});

test("finger pointers encode as generic-finger touch events", () => {
  const size = { videoWidth: 1080, videoHeight: 1920 };
  assert.deepEqual(
    hex(
      codec.touchEventPayloads({
        action: "pointer",
        eventType: "move",
        pointerId: 3,
        x: 100,
        y: 200,
        ...size,
      }),
    ),
    [
      wire(
        "02",
        "02",
        "0000000000000003",
        AT_100_200,
        SIZE_1080_1920,
        "ffff",
        "00000000",
        "00000000",
      ),
    ],
  );
  assert.deepEqual(
    hex(
      codec.touchEventPayloads({
        action: "pointer",
        eventType: "cancel",
        x: 100,
        y: 200,
        ...size,
      }),
    ),
    [
      wire(
        "02",
        "01",
        FINGER,
        AT_100_200,
        SIZE_1080_1920,
        "0000",
        "00000000",
        "00000000",
      ),
    ],
  );
  assert.equal(
    codec.touchEventPayloads({
      action: "pointer",
      eventType: "down",
      x: 1,
      y: 1,
      videoWidth: 0,
      videoHeight: 1920,
    }),
    null,
  );
});

test("a display resize encodes its size and saturates at u16", () => {
  assert.deepEqual(
    hex(codec.resizeDisplayPayload({ width: 1280, height: 720 })),
    [wire("15", "0500", "02d0")],
  );
  assert.deepEqual(
    hex(codec.resizeDisplayPayload({ width: 70_000, height: 720 })),
    [wire("15", "ffff", "02d0")],
  );
});
