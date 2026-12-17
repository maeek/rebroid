import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { RfbProtocolError } from "./errors";
import { Framebuffer } from "./framebuffer";
import { decodeZrle, maxZrleInflatedBytes } from "./zrle";

const fresh = (width: number, height: number) => {
  const framebuffer = new Framebuffer();
  framebuffer.resize(width, height);
  return framebuffer;
};

const pixelAt = (framebuffer: Framebuffer, x: number, y: number) => [
  ...framebuffer.data.subarray(
    (y * framebuffer.width + x) * 3,
    (y * framebuffer.width + x) * 3 + 3,
  ),
];

// CPIXEL on the wire is blue, green, red.
const cpixel = (red: number, green: number, blue: number) => [blue, green, red];

const malformed = (error: unknown) =>
  error instanceof RfbProtocolError && error.code === "malformed";

describe("decodeZrle", () => {
  it("decodes a raw tile and a solid tile", () => {
    const framebuffer = fresh(2, 1);
    decodeZrle(
      framebuffer,
      { x: 0, y: 0, width: 2, height: 1 },
      Buffer.from([0, ...cpixel(1, 2, 3), ...cpixel(4, 5, 6)]),
    );
    assert.deepEqual(pixelAt(framebuffer, 0, 0), [1, 2, 3]);
    assert.deepEqual(pixelAt(framebuffer, 1, 0), [4, 5, 6]);
    decodeZrle(
      framebuffer,
      { x: 0, y: 0, width: 2, height: 1 },
      Buffer.from([1, ...cpixel(9, 8, 7)]),
    );
    assert.deepEqual(pixelAt(framebuffer, 1, 0), [9, 8, 7]);
  });

  it("decodes a packed palette with row padding (3 pixels wide, 1 bit each)", () => {
    const framebuffer = fresh(3, 2);
    decodeZrle(
      framebuffer,
      { x: 0, y: 0, width: 3, height: 2 },
      Buffer.from([
        2,
        ...cpixel(10, 0, 0),
        ...cpixel(0, 10, 0),
        0b10100000,
        0b01000000,
      ]),
    );
    assert.deepEqual(pixelAt(framebuffer, 0, 0), [0, 10, 0]);
    assert.deepEqual(pixelAt(framebuffer, 1, 0), [10, 0, 0]);
    assert.deepEqual(pixelAt(framebuffer, 2, 0), [0, 10, 0]);
    assert.deepEqual(pixelAt(framebuffer, 0, 1), [10, 0, 0]);
    assert.deepEqual(pixelAt(framebuffer, 1, 1), [0, 10, 0]);
  });

  it("decodes plain RLE runs that cross rows, with a multi-byte length", () => {
    const framebuffer = fresh(16, 17); // 272 pixels = 256 + 16
    decodeZrle(
      framebuffer,
      { x: 0, y: 0, width: 16, height: 17 },
      Buffer.from([128, ...cpixel(1, 1, 1), 255, 0, ...cpixel(2, 2, 2), 15]),
    );
    assert.deepEqual(pixelAt(framebuffer, 15, 15), [1, 1, 1]);
    assert.deepEqual(pixelAt(framebuffer, 0, 16), [2, 2, 2]);
    assert.deepEqual(pixelAt(framebuffer, 15, 16), [2, 2, 2]);
  });

  it("decodes palette RLE with single indexes and runs", () => {
    const framebuffer = fresh(4, 1);
    decodeZrle(
      framebuffer,
      { x: 0, y: 0, width: 4, height: 1 },
      Buffer.from([130, ...cpixel(5, 0, 0), ...cpixel(0, 5, 0), 0, 0x81, 2]),
    );
    assert.deepEqual(pixelAt(framebuffer, 0, 0), [5, 0, 0]);
    assert.deepEqual(pixelAt(framebuffer, 3, 0), [0, 5, 0]);
  });

  it("rejects truncated data, bad indexes, unused subencodings, overlong runs and trailing bytes", () => {
    const rect = { x: 0, y: 0, width: 2, height: 1 };
    const decode = (bytes: number[], r = rect) =>
      decodeZrle(fresh(2, 1), r, Buffer.from(bytes));
    assert.throws(() => decode([0, 1, 2, 3]), malformed);
    assert.throws(() => decode([]), malformed);
    assert.throws(
      () =>
        decode([
          3,
          ...cpixel(1, 1, 1),
          ...cpixel(2, 2, 2),
          ...cpixel(3, 3, 3),
          0b11000000,
        ]),
      malformed,
    );
    assert.throws(
      () => decode([20, ...Array<number>(60).fill(0), 0, 0]),
      malformed,
    );
    assert.throws(() => decode([129, 0]), malformed);
    assert.throws(() => decode([128, ...cpixel(1, 1, 1), 5]), malformed);
    assert.throws(() => decode([1, ...cpixel(1, 1, 1), 0]), malformed);
  });

  it("rejects a rectangle outside the framebuffer", () => {
    assert.throws(
      () =>
        decodeZrle(
          fresh(2, 2),
          { x: 1, y: 1, width: 2, height: 2 },
          Buffer.alloc(1),
        ),
      malformed,
    );
  });

  it("bounds the inflated size by the rectangle", () => {
    assert.equal(maxZrleInflatedBytes(64, 64), 64 * 64 * 4 + 1 + 127 * 3);
    assert.equal(maxZrleInflatedBytes(65, 1), 65 * 4 + 2 * (1 + 127 * 3));
  });

  it("writes runs, solid and raw tiles at the right offsets across several tiles", () => {
    // 70x66 at (3,2) in a 80x72 framebuffer: tiles of 64x64, 6x64, 64x2, 6x2.
    const framebuffer = fresh(80, 72);
    const rect = { x: 3, y: 2, width: 70, height: 66 };
    const expected = Buffer.alloc(80 * 72 * 3);
    const put = (x: number, y: number, c: number[]) =>
      Buffer.from(c).copy(expected, (y * 80 + x) * 3);
    const bytes: number[] = [];
    // Tile 1: plain RLE, a 3838-pixel run (1 + 15 * 255 + 12) then a 258-pixel run (1 + 255 + 2).
    bytes.push(128, ...cpixel(9, 8, 7), ...Array(15).fill(255), 12);
    bytes.push(...cpixel(4, 4, 4), 255, 2);
    for (let index = 0; index < 4096; index += 1) {
      const colour = index < 3838 ? [9, 8, 7] : [4, 4, 4];
      put(3 + (index % 64), 2 + Math.floor(index / 64), colour);
    }
    // Tile 2 (6x64): solid.
    bytes.push(1, ...cpixel(1, 2, 3));
    for (let y = 0; y < 64; y += 1) {
      for (let x = 0; x < 6; x += 1) put(3 + 64 + x, 2 + y, [1, 2, 3]);
    }
    // Tile 3 (64x2): raw.
    bytes.push(0);
    for (let index = 0; index < 128; index += 1) {
      const colour = [index, index + 1, index + 2];
      bytes.push(...cpixel(colour[0], colour[1], colour[2]));
      put(3 + (index % 64), 2 + 64 + Math.floor(index / 64), colour);
    }
    // Tile 4 (6x2): grey run across both rows.
    bytes.push(128, ...cpixel(7, 7, 7), 11);
    for (let index = 0; index < 12; index += 1) {
      put(3 + 64 + (index % 6), 2 + 64 + Math.floor(index / 6), [7, 7, 7]);
    }
    decodeZrle(framebuffer, rect, Buffer.from(bytes));
    assert.deepEqual(framebuffer.data, expected);
  });
});
