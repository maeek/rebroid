import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ClientMessageParser, type ClientMessage } from "./client-parser";
import { clipboardFlag, encoding, rfbLimits } from "./constants";
import { RfbProtocolError, type RfbProtocolErrorCode } from "./errors";
import {
  type PixelFormat,
  encodeClientCutText,
  encodeClientFence,
  encodeEnableContinuousUpdates,
  encodeFramebufferUpdateRequest,
  encodeKeyEvent,
  encodePointerEvent,
  encodeQemuAudio,
  encodeQemuExtendedKeyEvent,
  encodeSetDesktopSize,
  encodeSetEncodings,
  encodeSetPixelFormat,
} from "./messages";

const pixelFormat: PixelFormat = {
  bitsPerPixel: 16,
  depth: 16,
  bigEndian: true,
  trueColour: true,
  redMax: 31,
  greenMax: 63,
  blueMax: 31,
  redShift: 11,
  greenShift: 5,
  blueShift: 0,
};
const screen = { id: 1, x: 0, y: 0, width: 800, height: 600, flags: 0 };
const area = { x: 1, y: 2, width: 3, height: 4 };

const samples: { name: string; bytes: Buffer; expected: object }[] = [
  {
    name: "SetPixelFormat",
    bytes: encodeSetPixelFormat(pixelFormat),
    expected: { type: "setPixelFormat", pixelFormat },
  },
  {
    name: "SetEncodings",
    bytes: encodeSetEncodings([0, 1, encoding.extendedClipboard, -259]),
    expected: {
      type: "setEncodings",
      encodings: [0, 1, encoding.extendedClipboard, -259],
    },
  },
  {
    name: "SetEncodings with no entries",
    bytes: encodeSetEncodings([]),
    expected: { type: "setEncodings", encodings: [] },
  },
  {
    name: "FramebufferUpdateRequest",
    bytes: encodeFramebufferUpdateRequest(true, area),
    expected: { type: "framebufferUpdateRequest", incremental: true, ...area },
  },
  {
    name: "KeyEvent",
    bytes: encodeKeyEvent(true, 0xff0d),
    expected: { type: "keyEvent", down: true, keysym: 0xff0d },
  },
  {
    name: "PointerEvent",
    bytes: encodePointerEvent(5, 640, 480),
    expected: { type: "pointerEvent", buttons: 5, x: 640, y: 480 },
  },
  {
    name: "ClientCutText",
    bytes: encodeClientCutText(Buffer.from("hello")),
    expected: { type: "clientCutText", extended: false, payloadLength: 5 },
  },
  {
    name: "empty ClientCutText",
    bytes: encodeClientCutText(Buffer.alloc(0)),
    expected: { type: "clientCutText", extended: false, payloadLength: 0 },
  },
  {
    name: "extended ClientCutText",
    bytes: encodeClientCutText(
      Buffer.from(
        [0, 0, 0, 0, 1, 2, 3].map((byte, i) => (i === 0 ? 0x10 : byte)),
      ),
      true,
    ),
    expected: { type: "clientCutText", extended: true, payloadLength: 7 },
  },
  {
    name: "EnableContinuousUpdates",
    bytes: encodeEnableContinuousUpdates(true, area),
    expected: { type: "enableContinuousUpdates", enable: true, ...area },
  },
  {
    name: "ClientFence",
    bytes: encodeClientFence(0x80000001, Buffer.from("sync")),
    expected: {
      type: "clientFence",
      flags: 0x80000001,
      payload: Buffer.from("sync"),
    },
  },
  {
    name: "SetDesktopSize",
    bytes: encodeSetDesktopSize(1024, 768, [
      screen,
      { ...screen, id: 2, x: 800 },
    ]),
    expected: {
      type: "setDesktopSize",
      width: 1024,
      height: 768,
      screens: [screen, { ...screen, id: 2, x: 800 }],
    },
  },
  {
    name: "QEMU Extended Key Event",
    bytes: encodeQemuExtendedKeyEvent(true, 0x41, 0x1e),
    expected: {
      type: "qemuExtendedKeyEvent",
      down: true,
      keysym: 0x41,
      keycode: 0x1e,
    },
  },
  {
    name: "QEMU audio enable",
    bytes: encodeQemuAudio(0),
    expected: { type: "qemuAudio", operation: 0 },
  },
  {
    name: "QEMU audio disable",
    bytes: encodeQemuAudio(1),
    expected: { type: "qemuAudio", operation: 1 },
  },
  {
    name: "QEMU audio set format",
    bytes: encodeQemuAudio(2, {
      sampleFormat: 3,
      channels: 2,
      frequency: 44100,
    }),
    expected: { type: "qemuAudio", operation: 2 },
  },
];

const feed = (chunks: Buffer[]) => {
  const parser = new ClientMessageParser();
  return chunks.flatMap((chunk) => parser.push(chunk));
};

const assertParsed = (
  messages: ClientMessage[],
  expected: { bytes: Buffer; expected: object }[],
) => {
  assert.equal(messages.length, expected.length);
  messages.forEach((message, index) => {
    assert.deepEqual(message.raw, expected[index].bytes);
    assert.deepEqual(message, {
      ...expected[index].expected,
      raw: message.raw,
    });
  });
};

const protocolError = (code: RfbProtocolErrorCode) => (error: unknown) =>
  error instanceof RfbProtocolError && error.code === code;

describe("ClientMessageParser", () => {
  for (const sample of samples) {
    describe(sample.name, () => {
      it("parses whole", () => {
        assertParsed(feed([sample.bytes]), [sample]);
      });

      it("parses when split at every byte boundary", () => {
        for (let split = 1; split < sample.bytes.length; split += 1) {
          assertParsed(
            feed([
              sample.bytes.subarray(0, split),
              sample.bytes.subarray(split),
            ]),
            [sample],
          );
        }
      });

      it("parses one byte at a time", () => {
        const bytes = [...sample.bytes].map((byte) => Buffer.from([byte]));
        assertParsed(feed(bytes), [sample]);
      });

      it("emits nothing until the last byte arrives", () => {
        const parser = new ClientMessageParser();
        assert.deepEqual(parser.push(sample.bytes.subarray(0, -1)), []);
        assert.equal(parser.bufferedBytes, sample.bytes.length - 1);
        assert.equal(parser.push(sample.bytes.subarray(-1)).length, 1);
        assert.equal(parser.bufferedBytes, 0);
      });
    });
  }

  it("parses every message back to back, split at every byte boundary", () => {
    const all = Buffer.concat(samples.map((sample) => sample.bytes));
    for (let split = 1; split < all.length; split += 1) {
      assertParsed(
        feed([all.subarray(0, split), all.subarray(split)]),
        samples,
      );
    }
  });

  it("emits messages that copy nothing a later chunk could overwrite", () => {
    const chunk = Buffer.from(encodeKeyEvent(true, 1));
    const [message] = feed([chunk]);
    chunk.fill(0);
    assert.equal(message.type, "keyEvent");
  });

  describe("limits", () => {
    it("accepts 64 SetEncodings entries and rejects 65 from the header alone", () => {
      assert.equal(
        feed([encodeSetEncodings(Array.from({ length: 64 }, (_, i) => i))])
          .length,
        1,
      );
      const parser = new ClientMessageParser();
      assert.throws(
        () => parser.push(encodeSetEncodings(Array(65).fill(0)).subarray(0, 4)),
        protocolError("over_limit"),
      );
    });

    it("accepts 256 KiB of cut text and rejects one byte more from the header alone", () => {
      const limit = rfbLimits.clientCutTextBytes;
      assert.equal(feed([encodeClientCutText(Buffer.alloc(limit))]).length, 1);
      const parser = new ClientMessageParser();
      assert.throws(
        () =>
          parser.push(
            encodeClientCutText(Buffer.alloc(limit + 1)).subarray(0, 8),
          ),
        protocolError("over_limit"),
      );
    });

    it("applies the cut text limit to the extended form too", () => {
      const limit = rfbLimits.clientCutTextBytes;
      assert.equal(
        feed([encodeClientCutText(Buffer.alloc(limit), true)]).length,
        1,
      );
      assert.throws(
        () =>
          feed([
            encodeClientCutText(Buffer.alloc(limit + 1), true).subarray(0, 8),
          ]),
        protocolError("over_limit"),
      );
    });

    it("rejects the most negative cut text length", () => {
      const header = Buffer.alloc(8);
      header[0] = 6;
      header.writeInt32BE(-(2 ** 31), 4);
      assert.throws(() => feed([header]), protocolError("over_limit"));
    });

    it("rejects an extended cut text too short for its flags", () => {
      for (const size of [1, 2, 3]) {
        const header = Buffer.alloc(8);
        header[0] = 6;
        header.writeInt32BE(-size, 4);
        assert.throws(() => feed([header]), protocolError("bad_length"));
      }
    });

    it("accepts a 64-byte fence payload and rejects 65", () => {
      assert.equal(feed([encodeClientFence(1, Buffer.alloc(64))]).length, 1);
      assert.throws(
        () => feed([encodeClientFence(1, Buffer.alloc(65)).subarray(0, 9)]),
        protocolError("over_limit"),
      );
    });

    it("accepts 16 screens and rejects 17", () => {
      const screens = (count: number) =>
        Array.from({ length: count }, (_, id) => ({ ...screen, id }));
      assert.equal(feed([encodeSetDesktopSize(1, 1, screens(16))]).length, 1);
      assert.throws(
        () => feed([encodeSetDesktopSize(1, 1, screens(17)).subarray(0, 8)]),
        protocolError("over_limit"),
      );
    });
  });

  describe("malformed input", () => {
    it("rejects an unknown message type from its first byte", () => {
      for (const type of [1, 7, 149, 151, 247, 249, 250, 252, 253, 254]) {
        assert.throws(
          () => feed([Buffer.from([type])]),
          protocolError("unknown_message_type"),
          `type ${type}`,
        );
      }
    });

    it("rejects an unknown QEMU subtype", () => {
      assert.throws(
        () => feed([Buffer.from([255, 2])]),
        protocolError("unknown_submessage_type"),
      );
    });

    it("rejects an unknown QEMU audio operation", () => {
      assert.throws(
        () => feed([Buffer.from([255, 1, 0, 3])]),
        protocolError("bad_length"),
      );
    });

    it("keeps failing after an error, even for valid input", () => {
      const parser = new ClientMessageParser();
      assert.throws(
        () => parser.push(Buffer.from([7])),
        protocolError("unknown_message_type"),
      );
      assert.throws(
        () => parser.push(encodeKeyEvent(true, 1)),
        protocolError("unknown_message_type"),
      );
    });

    it("returns the messages before a bad one only when the error is not thrown first", () => {
      const parser = new ClientMessageParser();
      assert.equal(parser.push(encodeKeyEvent(true, 1)).length, 1);
      assert.throws(() => parser.push(Buffer.from([7])), RfbProtocolError);
    });
  });

  it("recognises the extended clipboard flags in a notify message", () => {
    const flags = Buffer.alloc(4);
    flags.writeUInt32BE((clipboardFlag.notify | clipboardFlag.text) >>> 0);
    const [message] = feed([encodeClientCutText(flags, true)]);
    assert.deepEqual(
      message.type === "clientCutText" && [
        message.extended,
        message.payloadLength,
      ],
      [true, 4],
    );
  });
});
