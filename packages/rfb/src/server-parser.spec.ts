import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { clientPixelFormat } from "./client";
import { encoding } from "./constants";
import { RfbProtocolError } from "./errors";
import {
  encodeEndOfContinuousUpdates,
  encodePixelFormat,
  encodeQemuAudioFromServer,
  encodeServerFence,
} from "./messages";
import { ServerMessageParser } from "./server-parser";

const u16 = (...values: number[]) => {
  const bytes = Buffer.alloc(values.length * 2);
  values.forEach((value, index) => bytes.writeUInt16BE(value, index * 2));
  return bytes;
};
const u32 = (value: number) => {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32BE(value);
  return bytes;
};
const filled = (length: number) => Buffer.alloc(length, 0xff);

const serverInit = Buffer.concat([
  u16(800, 600),
  encodePixelFormat(clientPixelFormat),
  u32(4),
  Buffer.from("test"),
]);

const rect = (type: number, width: number, height: number, data: Buffer) => {
  const header = Buffer.concat([u16(0, 0, width, height), Buffer.alloc(4)]);
  header.writeInt32BE(type, 8);
  return Buffer.concat([header, data]);
};
const update = (count: number, ...rects: Buffer[]) =>
  Buffer.concat([Buffer.from([0, 0]), u16(count), ...rects]);

/** Data full of 0xFF, so a walk that ends early meets no message it knows. */
const rects: [name: string, bytes: Buffer][] = [
  ["Raw", rect(encoding.raw, 3, 2, filled(24))],
  ["CopyRect", rect(encoding.copyRect, 9, 9, filled(4))],
  ["RRE", rect(encoding.rre, 9, 9, Buffer.concat([u32(2), filled(4 + 24)]))],
  [
    "Hextile: raw, coloured subrectangles, plain ones and an empty tile",
    rect(
      encoding.hextile,
      20,
      20,
      Buffer.concat([
        Buffer.from([1]),
        filled(16 * 16 * 4),
        Buffer.from([2 | 8 | 16]),
        filled(4),
        Buffer.from([3]),
        filled(18),
        Buffer.from([2 | 4 | 8]),
        filled(8),
        Buffer.from([2]),
        filled(4),
        Buffer.from([0]),
      ]),
    ),
  ],
  ["Zlib", rect(encoding.zlib, 9, 9, Buffer.concat([u32(7), filled(7)]))],
  ["ZRLE", rect(encoding.zrle, 9, 9, Buffer.concat([u32(7), filled(7)]))],
  [
    "Tight fill",
    rect(encoding.tight, 9, 9, Buffer.concat([Buffer.from([0x80]), filled(3)])),
  ],
  [
    "Tight JPEG with a length of three bytes",
    rect(
      encoding.tight,
      9,
      9,
      Buffer.concat([Buffer.from([0x90, 0x80, 0x80, 0x01]), filled(16_384)]),
    ),
  ],
  [
    "TightPNG with a length of two bytes",
    rect(
      encoding.tightPng,
      9,
      9,
      Buffer.concat([Buffer.from([0xa0, 0x80, 0x01]), filled(128)]),
    ),
  ],
  [
    "Tight without a filter",
    rect(
      encoding.tight,
      9,
      9,
      Buffer.concat([Buffer.from([0x00, 5]), filled(5)]),
    ),
  ],
  [
    "Tight with two colours, too short for zlib",
    rect(
      encoding.tight,
      9,
      2,
      Buffer.concat([Buffer.from([0x40, 1, 1]), filled(6 + 4)]),
    ),
  ],
  [
    "Tight with a palette",
    rect(
      encoding.tight,
      9,
      2,
      Buffer.concat([
        Buffer.from([0x40, 1, 3]),
        filled(12),
        Buffer.from([6]),
        filled(6),
      ]),
    ),
  ],
  [
    "Tight with a gradient",
    rect(
      encoding.tight,
      9,
      2,
      Buffer.concat([Buffer.from([0x40, 2, 6]), filled(6)]),
    ),
  ],
  [
    "JPEG with a restart and a stuffed byte in its scan",
    rect(
      encoding.jpeg,
      9,
      9,
      Buffer.from([
        0xff, 0xd8, 0xff, 0xc0, 0, 4, 1, 2, 0xff, 0xda, 0, 3, 9, 1, 0xff, 0, 2,
        0xff, 0xd0, 3, 0xff, 0xd9,
      ]),
    ),
  ],
  [
    "H.264",
    rect(encoding.h264, 9, 9, Buffer.concat([u32(5), u32(0), filled(5)])),
  ],
  ["Cursor", rect(encoding.cursor, 9, 2, filled(9 * 2 * 4 + 2 * 2))],
  [
    "VMware cursor, classic and alpha",
    Buffer.concat([
      rect(
        encoding.vmwareCursor,
        2,
        2,
        Buffer.concat([Buffer.from([0, 0]), filled(32)]),
      ),
    ]),
  ],
  [
    "extended desktop size",
    rect(
      encoding.extendedDesktopSize,
      9,
      9,
      Buffer.concat([Buffer.from([2, 0, 0, 0]), filled(32)]),
    ),
  ],
  [
    "desktop name",
    rect(encoding.desktopName, 0, 0, Buffer.concat([u32(3), filled(3)])),
  ],
  ["LED state", rect(encoding.qemuLedState, 1, 1, filled(1))],
  ["desktop size", rect(encoding.desktopSize, 9, 9, Buffer.alloc(0))],
];

const parsed = (bytes: Buffer, chunkBytes: number) => {
  const parser = new ServerMessageParser();
  const found: { type: string; end: number }[] = [];
  for (let at = 0; at < bytes.length; at += chunkBytes) {
    for (const { type, end } of parser.push(
      bytes.subarray(at, at + chunkBytes),
    ))
      found.push({ type, end: at + end });
  }
  return { found, parser };
};

const assertEnds = (messages: [type: string, bytes: Buffer][]) => {
  const all: [string, Buffer][] = [["serverInit", serverInit], ...messages];
  let end = 0;
  const expected = all.map(([type, { length }]) => ({
    type,
    end: (end += length),
  }));
  const bytes = Buffer.concat(all.map(([, message]) => message));
  for (const chunkBytes of [bytes.length, 1, 7]) {
    const { found, parser } = parsed(bytes, chunkBytes);
    assert.deepEqual(found, expected);
    assert.equal(parser.isInMessage, false);
  }
};

describe("ServerMessageParser", () => {
  for (const [name, bytes] of rects) {
    it(`finds the end of an update with ${name}`, () => {
      assertEnds([
        ["framebufferUpdate", update(1, bytes)],
        ["bell", Buffer.from([2])],
      ]);
    });
  }

  it("counts several rectangles, and none", () => {
    assertEnds([
      ["framebufferUpdate", update(rects.length, ...rects.map(([, b]) => b))],
      ["framebufferUpdate", update(0)],
      ["bell", Buffer.from([2])],
    ]);
  });

  it("ends an update of an unknown count at its last rectangle", () => {
    const last = rect(encoding.lastRect, 0, 0, Buffer.alloc(0));
    assertEnds([
      ["framebufferUpdate", update(0xffff, rects[0][1], last)],
      ["bell", Buffer.from([2])],
    ]);
  });

  it("knows the other messages", () => {
    const negative = Buffer.alloc(4);
    negative.writeInt32BE(-6);
    assertEnds([
      ["bell", Buffer.from([2])],
      [
        "setColourMapEntries",
        Buffer.concat([Buffer.from([1, 0, 0, 0]), u16(2), filled(12)]),
      ],
      [
        "serverCutText",
        Buffer.concat([Buffer.from([3, 0, 0, 0]), u32(5), filled(5)]),
      ],
      [
        "serverCutText",
        Buffer.concat([Buffer.from([3, 0, 0, 0]), negative, filled(6)]),
      ],
      ["endOfContinuousUpdates", encodeEndOfContinuousUpdates()],
      ["serverFence", encodeServerFence(filled(8))],
      ["xvp", Buffer.from([250, 0, 1, 1])],
      ["qemuAudio", encodeQemuAudioFromServer("begin")],
      ["qemuAudio", encodeQemuAudioFromServer("data", filled(7))],
    ]);
  });

  it("reads pixels in the format the viewer asked for", () => {
    const parser = new ServerMessageParser();
    parser.push(serverInit);
    parser.setPixelFormat({
      ...clientPixelFormat,
      bitsPerPixel: 16,
      depth: 16,
      redMax: 31,
      greenMax: 63,
      blueMax: 31,
    });
    const bytes = update(
      2,
      rect(encoding.raw, 3, 2, filled(12)),
      rect(encoding.tight, 9, 9, Buffer.from([0x80, 1, 2])),
    );
    assert.deepEqual(parser.push(bytes), [
      { type: "framebufferUpdate", end: bytes.length, isAside: false },
    ]);
  });

  it("tells an update without a picture from one with", () => {
    const pointer = rect(encoding.cursor, 9, 2, filled(2 * (9 * 4 + 2)));
    const pixels = rect(encoding.raw, 3, 2, filled(24));
    const size = rect(encoding.desktopSize, 9, 9, Buffer.alloc(0));
    for (const [bytes, isAside] of [
      [update(1, pointer), true],
      [update(1, size), true],
      [update(1, pixels), false],
      [update(2, pointer, pixels), false],
      [update(0), false],
      [Buffer.from([2]), false],
    ] as const) {
      const parser = new ServerMessageParser();
      parser.push(serverInit);
      assert.equal(parser.push(bytes)[0].isAside, isAside);
    }
  });

  it("refuses what it does not know", () => {
    for (const bytes of [
      Buffer.from([99]),
      update(1, rect(1234, 1, 1, Buffer.alloc(0))),
      update(1, rect(encoding.tight, 9, 9, Buffer.from([0xb0]))),
    ]) {
      const parser = new ServerMessageParser();
      parser.push(serverInit);
      assert.throws(() => parser.push(bytes), RfbProtocolError);
    }
  });

  it("follows what QEMU sent", () => {
    for (const name of ["qemu-raw", "qemu-zlib", "qemu-zrle"]) {
      const bytes = readFileSync(
        join(__dirname, "..", "fixtures", "qemu", `${name}.rfb`),
      );
      const parser = new ServerMessageParser();
      parser.push(serverInit);
      const ends = parser.push(bytes);
      assert.equal(parser.isInMessage, false, name);
      assert.equal(ends.at(-1)?.end, bytes.length, name);
    }
  });
});
