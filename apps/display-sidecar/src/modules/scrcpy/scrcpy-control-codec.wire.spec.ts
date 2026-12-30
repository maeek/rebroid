import assert from "node:assert/strict";
import test from "node:test";
import {
  viewerCommands,
  type ViewerCommand,
} from "@rebroid/core/android/viewer-control";
import type { TouchControlPayload } from "../shared/display-control.types";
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

const MOUSE = "ffffffffffffffff";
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

test("the resolved character is sent as text whatever its key code or Alt, and keyup sends nothing", () => {
  for (const [key, code, altKey] of [
    ["~", "Backquote", false],
    ["!", "Digit1", false],
    ["z", "KeyY", false],
    ...Array.from(
      "ąćęłńóśźżĄĆĘŁŃÓŚŹŻ🙂",
      (key) => [key, "KeyA", true] as const,
    ),
  ] as const) {
    const event = { eventType: "keydown", key, code, altKey } as const;
    const text = Buffer.from(key);
    assert.deepEqual(hex(codec.keyboardEventPayloads(event)), [
      wire(
        "01",
        text.length.toString(16).padStart(8, "0"),
        text.toString("hex"),
      ),
    ]);
    assert.equal(
      codec.keyboardEventPayloads({ ...event, eventType: "keyup" }),
      null,
    );
  }
});

test("clipboard writes carry a zero sequence, the paste flag and UTF-8 text", () => {
  assert.deepEqual(hex(codec.clipboardPayload("ok", true)), [
    wire("09", "0000000000000000", "01", "00000002", "6f6b"),
  ]);
  assert.deepEqual(hex(codec.clipboardPayload("")), [
    wire("09", "0000000000000000", "00", "00000000"),
  ]);
});

test("scroll events encode position and fixed-point deltas", () => {
  assert.deepEqual(
    hex(
      codec.scrollEventPayload({
        x: 10.4,
        y: 20.6,
        videoWidth: 1080,
        videoHeight: 1920,
        horizontal: -1,
        vertical: 0.5,
      }),
    ),
    [
      wire(
        "03",
        "0000000a 00000015",
        SIZE_1080_1920,
        "f800",
        "0400",
        "00000000",
      ),
    ],
  );
  // Positions clamp to the frame; deltas saturate at the i16 range.
  assert.deepEqual(
    hex(
      codec.scrollEventPayload({
        x: 5000,
        y: -3,
        videoWidth: 1080,
        videoHeight: 1920,
        horizontal: -16,
        vertical: 16,
      }),
    ),
    [
      wire(
        "03",
        "00000437 00000000",
        SIZE_1080_1920,
        "8000",
        "7fff",
        "00000000",
      ),
    ],
  );
});

test("taps, swipes and finger pointers encode as generic-finger touch events", () => {
  const size = { videoWidth: 1080, videoHeight: 1920 };
  assert.deepEqual(
    hex(codec.touchEventPayloads({ action: "tap", x: 100, y: 200, ...size })),
    [
      wire(
        "02",
        "00",
        FINGER,
        AT_100_200,
        SIZE_1080_1920,
        "ffff",
        "00000000",
        "00000000",
      ),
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
  assert.deepEqual(
    hex(
      codec.touchEventPayloads({
        action: "swipe",
        x1: 10,
        y1: 20,
        x2: 30,
        y2: 40,
        ...size,
      }),
    ),
    [
      wire(
        "02",
        "00",
        FINGER,
        "0000000a 00000014",
        SIZE_1080_1920,
        "ffff",
        "00000000",
        "00000000",
      ),
      wire(
        "02",
        "02",
        FINGER,
        "0000001e 00000028",
        SIZE_1080_1920,
        "ffff",
        "00000000",
        "00000000",
      ),
      wire(
        "02",
        "01",
        FINGER,
        "0000001e 00000028",
        SIZE_1080_1920,
        "0000",
        "00000000",
        "00000000",
      ),
    ],
  );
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
      action: "tap",
      x: 1,
      y: 1,
      videoWidth: 0,
      videoHeight: 1920,
    }),
    null,
  );
});

test("mouse pointers encode as the scrcpy mouse with hover and buttons", () => {
  const mouse = (event: Omit<TouchControlPayload, "action" | "pointerType">) =>
    hex(
      codec.touchEventPayloads({
        action: "pointer",
        pointerType: "mouse",
        x: 100,
        y: 200,
        videoWidth: 1080,
        videoHeight: 1920,
        ...event,
      }),
    );

  // A primary press defaults the action button and adds it to the mask.
  assert.deepEqual(mouse({ eventType: "down" }), [
    wire(
      "02",
      "00",
      MOUSE,
      AT_100_200,
      SIZE_1080_1920,
      "ffff",
      "00000001",
      "00000001",
    ),
  ]);
  assert.deepEqual(mouse({ eventType: "down", actionButton: 2, buttons: 1 }), [
    wire(
      "02",
      "00",
      MOUSE,
      AT_100_200,
      SIZE_1080_1920,
      "ffff",
      "00000002",
      "00000003",
    ),
  ]);
  // A move with no buttons is a hover; with buttons it is a drag.
  assert.deepEqual(mouse({ eventType: "move" }), [
    wire(
      "02",
      "07",
      MOUSE,
      AT_100_200,
      SIZE_1080_1920,
      "0000",
      "00000000",
      "00000000",
    ),
  ]);
  assert.deepEqual(mouse({ eventType: "move", buttons: 1 }), [
    wire(
      "02",
      "02",
      MOUSE,
      AT_100_200,
      SIZE_1080_1920,
      "ffff",
      "00000000",
      "00000001",
    ),
  ]);
  // A release names the released button and leaves no pressed buttons.
  assert.deepEqual(mouse({ eventType: "up", actionButton: 4, buttons: 1 }), [
    wire(
      "02",
      "01",
      MOUSE,
      AT_100_200,
      SIZE_1080_1920,
      "0000",
      "00000004",
      "00000000",
    ),
  ]);
  assert.deepEqual(mouse({ eventType: "cancel" }), [
    wire(
      "02",
      "01",
      MOUSE,
      AT_100_200,
      SIZE_1080_1920,
      "0000",
      "00000001",
      "00000000",
    ),
  ]);
  // Coordinates round and clamp at zero; the frame size saturates at u16.
  assert.deepEqual(
    mouse({ eventType: "move", x: -5, y: 10.6, videoWidth: 70000 }),
    [
      wire(
        "02",
        "07",
        MOUSE,
        "00000000 0000000b",
        "ffff 0780",
        "0000",
        "00000000",
        "00000000",
      ),
    ],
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
