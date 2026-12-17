#!/usr/bin/env node
// Generates the RFB decoder fixtures in this directory.
//
// Independent of the package: it imports nothing from ../src and shares no
// code with the decoders. It builds a small image from a per-tile
// specification, encodes it with its own Raw, CopyRect, Zlib and ZRLE
// encoders (persistent deflate streams, sync-flushed per rectangle, as a
// server does), and writes the server-to-client bytes plus the framebuffer a
// correct client ends with.
//
//   node fixtures/generate.mjs
//
// Ticket 04's captures from a real QEMU replace or augment these once they
// exist (see README.md).
import { createDeflate, constants, deflateSync } from "node:zlib";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const W = 150;
const H = 100;

// ---- the image model: pixels[y][x] = [r, g, b] ----
const image = Array.from({ length: H }, () =>
  Array.from({ length: W }, () => [0, 0, 0]),
);

const paletteColors = [
  [0, 0, 0],
  [255, 255, 255],
  [200, 30, 30],
  [30, 200, 30],
  [30, 30, 200],
  [220, 220, 40],
  [40, 220, 220],
  [220, 40, 220],
  [128, 128, 128],
  [90, 60, 30],
  [250, 150, 0],
  [10, 90, 160],
  [160, 10, 90],
];

/** Pixels of a tile-shaped region as a flat list in reading order. */
const region = (x, y, w, h) => {
  const out = [];
  for (let row = 0; row < h; row += 1) {
    for (let col = 0; col < w; col += 1) out.push({ x: x + col, y: y + row });
  }
  return out;
};

const setRegion = (x, y, w, h, colorAt) => {
  region(x, y, w, h).forEach((p, index) => {
    image[p.y][p.x] = colorAt(index, p.x - x, p.y - y);
  });
};

const runsToColors = (runs) => {
  const list = [];
  for (const [color, length] of runs) {
    for (let i = 0; i < length; i += 1) list.push(color);
  }
  return list;
};

// ---- encoders ----
const bgrx = (c) => Buffer.from([c[2], c[1], c[0], 0]);
const cpixel = (c) => Buffer.from([c[2], c[1], c[0]]);
const sameColor = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

const runLengthBytes = (length) => {
  const bytes = [];
  let rest = length - 1;
  while (rest >= 255) {
    bytes.push(255);
    rest -= 255;
  }
  bytes.push(rest);
  return Buffer.from(bytes);
};

const uniqueColors = (pixels) => {
  const colors = [];
  for (const p of pixels) {
    if (!colors.some((c) => sameColor(c, p))) colors.push(p);
  }
  return colors;
};

const runsOf = (pixels) => {
  const runs = [];
  for (const p of pixels) {
    const last = runs[runs.length - 1];
    if (last && sameColor(last[0], p)) last[1] += 1;
    else runs.push([p, 1]);
  }
  return runs;
};

/** Encodes one tile (pixels in reading order) with the forced mode. */
const encodeTile = (mode, pixels, width) => {
  if (mode === "raw") {
    return Buffer.concat([Buffer.from([0]), ...pixels.map(cpixel)]);
  }
  if (mode === "solid") {
    if (uniqueColors(pixels).length !== 1) throw new Error("not solid");
    return Buffer.concat([Buffer.from([1]), cpixel(pixels[0])]);
  }
  if (mode === "packed") {
    const palette = uniqueColors(pixels);
    if (palette.length < 2 || palette.length > 16) throw new Error("palette");
    const bits = palette.length === 2 ? 1 : palette.length <= 4 ? 2 : 4;
    const rows = pixels.length / width;
    const out = [];
    for (let row = 0; row < rows; row += 1) {
      let byte = 0;
      let used = 0;
      for (let col = 0; col < width; col += 1) {
        const index = palette.findIndex((c) =>
          sameColor(c, pixels[row * width + col]),
        );
        byte = (byte << bits) | index;
        used += bits;
        if (used === 8) {
          out.push(byte);
          byte = 0;
          used = 0;
        }
      }
      if (used > 0) out.push(byte << (8 - used));
    }
    return Buffer.concat([
      Buffer.from([palette.length]),
      ...palette.map(cpixel),
      Buffer.from(out),
    ]);
  }
  if (mode === "rle") {
    return Buffer.concat([
      Buffer.from([128]),
      ...runsOf(pixels).flatMap(([c, n]) => [cpixel(c), runLengthBytes(n)]),
    ]);
  }
  if (mode === "prle") {
    const palette = uniqueColors(pixels);
    if (palette.length < 2 || palette.length > 127) throw new Error("palette");
    const parts = [Buffer.from([128 + palette.length]), ...palette.map(cpixel)];
    for (const [c, n] of runsOf(pixels)) {
      const index = palette.findIndex((p) => sameColor(p, c));
      if (n === 1) parts.push(Buffer.from([index]));
      else parts.push(Buffer.from([index | 128]), runLengthBytes(n));
    }
    return Buffer.concat(parts);
  }
  throw new Error(`mode ${mode}`);
};

/** ZRLE payload for a rectangle: tile modes are looked up by `modeFor(tileColumn, tileRow)`. */
const zrlePayload = (x, y, w, h, modeFor) => {
  const parts = [];
  for (let ty = 0; ty < h; ty += 64) {
    for (let tx = 0; tx < w; tx += 64) {
      const tw = Math.min(64, w - tx);
      const th = Math.min(64, h - ty);
      const pixels = region(x + tx, y + ty, tw, th).map((p) => image[p.y][p.x]);
      parts.push(encodeTile(modeFor(tx / 64, ty / 64), pixels, tw));
    }
  }
  return Buffer.concat(parts);
};

const rawPayload = (x, y, w, h) =>
  Buffer.concat(region(x, y, w, h).map((p) => bgrx(image[p.y][p.x])));

// ---- persistent deflate, sync-flushed after each rectangle ----
const makeDeflater = () => {
  const stream = createDeflate({ level: 6 });
  const chunks = [];
  stream.on("data", (c) => chunks.push(c));
  return (data) =>
    new Promise((resolve) => {
      stream.write(data);
      stream.flush(constants.Z_SYNC_FLUSH, () => {
        resolve(Buffer.concat(chunks.splice(0)));
      });
    });
};

// ---- wire framing ----
const u32 = (v) => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(v >>> 0);
  return b;
};
const rectHeader = (x, y, w, h, enc) => {
  const b = Buffer.alloc(12);
  b.writeUInt16BE(x, 0);
  b.writeUInt16BE(y, 2);
  b.writeUInt16BE(w, 4);
  b.writeUInt16BE(h, 6);
  b.writeInt32BE(enc, 8);
  return b;
};
const update = (rects) =>
  Buffer.concat([
    Buffer.from([0, 0, rects.length >> 8, rects.length & 255]),
    ...rects,
  ]);

const rawRect = (x, y, w, h) =>
  Buffer.concat([rectHeader(x, y, w, h, 0), rawPayload(x, y, w, h)]);
const copyRect = (x, y, w, h, sx, sy) =>
  Buffer.concat([
    rectHeader(x, y, w, h, 1),
    Buffer.from([sx >> 8, sx & 255, sy >> 8, sy & 255]),
  ]);
const compressedRect = async (deflate, enc, x, y, w, h, payload) => {
  const data = await deflate(payload);
  return Buffer.concat([rectHeader(x, y, w, h, enc), u32(data.length), data]);
};

const writeExpected = (name) => {
  const out = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1)
      Buffer.from(image[y][x]).copy(out, (y * W + x) * 3);
  }
  writeFileSync(join(here, `${name}.rgb`), out);
  return out;
};

// ---- PNG (its own CRC-32; scanlines use the Sub filter so a decoder has to unfilter) ----
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const byte of buf) c = crcTable[(c ^ byte) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const pngChunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type), data]);
  return Buffer.concat([u32(data.length), body, u32(crc32(body))]);
};
const png = (w, h, rgb) => {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const rows = [];
  for (let y = 0; y < h; y += 1) {
    const row = Buffer.alloc(1 + w * 3);
    row[0] = 1; // Sub
    for (let i = 0; i < w * 3; i += 1) {
      const left = i >= 3 ? rgb[y * w * 3 + i - 3] : 0;
      row[1 + i] = (rgb[y * w * 3 + i] - left) & 255;
    }
    rows.push(row);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(Buffer.concat(rows))),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
};

// ---- build ----
// Tile layout of the 150x100 frame (64x64 tiles; the last column is 22 wide, the last row 36 high):
//   (0,0) noisy -> raw          (1,0) solid            (2,0) two colours -> packed, 22-wide (padding bits)
//   (0,1) four colours -> packed (1,1) long runs -> palette RLE   (2,1) runs -> plain RLE
setRegion(0, 0, 64, 64, (_, x, y) => [
  (x * 7 + y * 3) & 255,
  (x * 5 + y * 11) & 255,
  (x * y) & 255,
]);
setRegion(64, 0, 64, 64, () => [30, 144, 255]);
setRegion(128, 0, 22, 64, (_, x, y) =>
  (x * 3 + y) % 5 < 2 ? paletteColors[1] : paletteColors[2],
);
setRegion(
  0,
  64,
  64,
  36,
  (_, x, y) => paletteColors[3 + (((x >> 3) + (y >> 2)) % 4)],
);
setRegion(64, 64, 64, 36, (index) => {
  const colors = runsToColors([
    [paletteColors[0], 600],
    [paletteColors[1], 1],
    [paletteColors[2], 1],
    [paletteColors[3], 1],
    [paletteColors[4], 700],
    [paletteColors[5], 256],
    [paletteColors[6], 255],
    [paletteColors[7], 300],
    [paletteColors[8], 190],
  ]);
  return colors[index];
});
setRegion(128, 64, 22, 36, (index) => {
  const colors = runsToColors([
    [paletteColors[9], 1],
    [paletteColors[10], 254],
    [paletteColors[11], 255],
    [paletteColors[12], 256],
    [paletteColors[0], 26],
  ]);
  return colors[index];
});

const fullModes = {
  "0,0": "raw",
  "1,0": "solid",
  "2,0": "packed",
  "0,1": "packed",
  "1,1": "prle",
  "2,1": "rle",
};
const fullMode = (tx, ty) => fullModes[`${tx},${ty}`];

// Fixture 1: Raw frame, then an overlapping CopyRect and a small Raw patch.
{
  const first = update([rawRect(0, 0, W, H)]);
  // CopyRect: source (10,20) 60x40 to (20,30): the areas overlap, so the source must be read first.
  const snapshot = image.map((row) => row.map((c) => [...c]));
  for (let row = 0; row < 40; row += 1) {
    for (let col = 0; col < 60; col += 1)
      image[30 + row][20 + col] = snapshot[20 + row][10 + col];
  }
  setRegion(140, 90, 5, 5, (_, x, y) => [x * 50, y * 50, 255 - x * 40]);
  const second = update([
    copyRect(20, 30, 60, 40, 10, 20),
    rawRect(140, 90, 5, 5),
  ]);
  writeFileSync(join(here, "raw-copyrect.rfb"), Buffer.concat([first, second]));
  writeExpected("raw-copyrect");
}

// Reset the image to the base frame for the compressed fixtures.
const base = () => {
  setRegion(0, 0, 64, 64, (_, x, y) => [
    (x * 7 + y * 3) & 255,
    (x * 5 + y * 11) & 255,
    (x * y) & 255,
  ]);
  setRegion(64, 0, 64, 64, () => [30, 144, 255]);
  setRegion(128, 0, 22, 64, (_, x, y) =>
    (x * 3 + y) % 5 < 2 ? paletteColors[1] : paletteColors[2],
  );
  setRegion(
    0,
    64,
    64,
    36,
    (_, x, y) => paletteColors[3 + (((x >> 3) + (y >> 2)) % 4)],
  );
  setRegion(
    64,
    64,
    64,
    36,
    (index) =>
      runsToColors([
        [paletteColors[0], 600],
        [paletteColors[1], 1],
        [paletteColors[2], 1],
        [paletteColors[3], 1],
        [paletteColors[4], 700],
        [paletteColors[5], 256],
        [paletteColors[6], 255],
        [paletteColors[7], 300],
        [paletteColors[8], 190],
      ])[index],
  );
  setRegion(
    128,
    64,
    22,
    36,
    (index) =>
      runsToColors([
        [paletteColors[9], 1],
        [paletteColors[10], 254],
        [paletteColors[11], 255],
        [paletteColors[12], 256],
        [paletteColors[0], 26],
      ])[index],
  );
};

// Fixture 2: ZRLE, every subencoding; the second rectangle continues the same zlib stream.
{
  base();
  const deflate = makeDeflater();
  const first = update([
    await compressedRect(
      deflate,
      16,
      0,
      0,
      W,
      H,
      zrlePayload(0, 0, W, H, fullMode),
    ),
  ]);
  // Second update: a 70x20 area at (10,10) = a 64-wide tile (twelve colours, 4-bit packed) and a 6-wide solid tile.
  setRegion(10, 10, 64, 20, (_, x, y) => paletteColors[(x + y * 3) % 12]);
  setRegion(74, 10, 6, 20, () => [12, 34, 56]);
  const second = update([
    await compressedRect(
      deflate,
      16,
      10,
      10,
      70,
      20,
      zrlePayload(10, 10, 70, 20, (tx) => (tx === 0 ? "packed" : "solid")),
    ),
    // A third rectangle in the same message: a 3x3 raw-mode ZRLE tile, to prove state carries between rectangles.
    await (async () => {
      setRegion(100, 80, 3, 3, (_, x, y) => [x * 100, y * 100, 7]);
      return compressedRect(
        deflate,
        16,
        100,
        80,
        3,
        3,
        zrlePayload(100, 80, 3, 3, () => "raw"),
      );
    })(),
  ]);
  writeFileSync(join(here, "zrle.rfb"), Buffer.concat([first, second]));
  const expected = writeExpected("zrle");
  writeFileSync(join(here, "golden.png"), png(W, H, expected));
}

// Fixture 3: Zlib encoding (zlib-compressed Raw), two rectangles on one stream.
{
  base();
  const deflate = makeDeflater();
  const first = update([
    await compressedRect(deflate, 6, 0, 0, W, H, rawPayload(0, 0, W, H)),
  ]);
  setRegion(33, 7, 40, 31, (_, x, y) => [(x * 6) & 255, (y * 8) & 255, 90]);
  const second = update([
    await compressedRect(deflate, 6, 33, 7, 40, 31, rawPayload(33, 7, 40, 31)),
  ]);
  writeFileSync(join(here, "zlib.rfb"), Buffer.concat([first, second]));
  writeExpected("zlib");
}

console.log("fixtures written");
