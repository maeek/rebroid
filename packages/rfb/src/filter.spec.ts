import { describe, it } from "vitest";
import assert from "node:assert/strict";
import { ClientMessageParser } from "./client-parser";
import { clipboardFlag, encoding } from "./constants";
import { type FilterPolicy, filterClientMessage } from "./filter";
import {
  encodeClientCutText,
  encodeKeyEvent,
  encodePointerEvent,
  encodeQemuAudio,
  encodeQemuExtendedKeyEvent,
  encodeSetDesktopSize,
  encodeSetEncodings,
} from "./messages";

const parse = (bytes: Buffer) => new ClientMessageParser().push(bytes)[0];
const filter = (bytes: Buffer, policy: Partial<FilterPolicy>) =>
  filterClientMessage(parse(bytes), {
    control: false,
    clipboard: false,
    resizeLocked: false,
    clipboardLocked: false,
    ...policy,
  });

const screen = { id: 0, x: 0, y: 0, width: 1, height: 1, flags: 0 };
const pass = { action: "pass" };
const drop = { action: "drop" };

describe("filterClientMessage", () => {
  it("needs control for keys, pointer and QEMU keys", () => {
    for (const bytes of [
      encodeKeyEvent(true, 65),
      encodePointerEvent(1, 2, 3),
      encodeQemuExtendedKeyEvent(true, 65, 30),
    ]) {
      assert.deepEqual(filter(bytes, { control: false }), drop);
      assert.deepEqual(filter(bytes, { control: true }), pass);
      assert.deepEqual(
        filter(bytes, { control: false, clipboard: true }),
        drop,
      );
    }
  });

  it("needs control and an unlocked resolution to resize", () => {
    const bytes = encodeSetDesktopSize(800, 600, [screen]);
    assert.deepEqual(filter(bytes, { control: true }), pass);
    assert.deepEqual(filter(bytes, { control: false }), drop);
    assert.deepEqual(
      filter(bytes, { control: true, resizeLocked: true }),
      drop,
    );
    assert.deepEqual(
      filter(bytes, { control: false, resizeLocked: true }),
      drop,
    );
  });

  it("needs clipboard for cut text, plain or extended", () => {
    for (const bytes of [
      encodeClientCutText(Buffer.from("x")),
      encodeClientCutText(Buffer.alloc(4), true),
    ]) {
      assert.deepEqual(filter(bytes, { clipboard: true }), pass);
      assert.deepEqual(
        filter(bytes, { clipboard: false, control: true }),
        drop,
      );
    }
  });

  it("keeps text off a locked clipboard, but lets the viewer read it and negotiate", () => {
    const extended = (flags: number) => {
      const body = Buffer.alloc(4);
      body.writeUInt32BE(flags >>> 0);
      return encodeClientCutText(body, true);
    };
    const locked = { clipboard: true, clipboardLocked: true };
    for (const bytes of [
      encodeClientCutText(Buffer.from("x")),
      extended(clipboardFlag.provide | clipboardFlag.text),
      extended(clipboardFlag.notify | clipboardFlag.text),
      extended(0),
      extended(clipboardFlag.notify | clipboardFlag.peek),
      extended(clipboardFlag.notify | clipboardFlag.request),
      extended(clipboardFlag.provide | clipboardFlag.peek),
      extended(clipboardFlag.provide | clipboardFlag.request),
    ])
      assert.deepEqual(filter(bytes, locked), drop);
    const everyAction = extended(
      clipboardFlag.caps |
        clipboardFlag.request |
        clipboardFlag.peek |
        clipboardFlag.notify |
        clipboardFlag.provide,
    );
    assert.deepEqual(filter(everyAction, locked), pass);
    for (const flag of ["caps", "request", "peek"] as const)
      assert.deepEqual(
        filter(extended(clipboardFlag[flag] | clipboardFlag.text), locked),
        pass,
      );
  });

  it("always drops QEMU audio messages", () => {
    for (const bytes of [
      encodeQemuAudio(0),
      encodeQemuAudio(1),
      encodeQemuAudio(2, { sampleFormat: 1, channels: 1, frequency: 8000 }),
    ]) {
      assert.deepEqual(filter(bytes, { control: true, clipboard: true }), drop);
    }
  });

  describe("SetEncodings", () => {
    const rewritten = (result: ReturnType<typeof filter>) => {
      assert.equal(result.action, "rewrite");
      return parse((result as { bytes: Buffer }).bytes);
    };

    it("removes the extended clipboard without clipboard, keeping the order of the rest", () => {
      const result = filter(
        encodeSetEncodings([0, encoding.extendedClipboard, 1, -223]),
        { clipboard: false },
      );
      assert.deepEqual(
        (rewritten(result) as { encodings: number[] }).encodings,
        [0, 1, -223],
      );
    });

    it("always removes the audio, XVP and extended mouse button pseudo-encodings", () => {
      for (const policy of [
        { clipboard: true, control: true },
        { clipboard: false, control: false },
      ]) {
        const result = filter(
          encodeSetEncodings([
            0,
            encoding.qemuAudio,
            encoding.xvp,
            encoding.extendedMouseButtons,
            1,
          ]),
          policy,
        );
        assert.deepEqual(
          (rewritten(result) as { encodings: number[] }).encodings,
          [0, 1],
        );
      }
    });
  });
});
