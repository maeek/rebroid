// Manual benchmark: node bench/bench.mjs (run `pnpm build` first). Not part of the tests.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const __dirname = dirname(fileURLToPath(import.meta.url));
import { performance } from "node:perf_hooks";
import { RfbClient } from "../dist/client.js";
import { createFakeRfbServer } from "../dist/testing/index.js";

const directory = join(__dirname, "..", "fixtures", "qemu");
const info = JSON.parse(readFileSync(join(directory, "qemu.json"), "utf8"));
const runs = 20;
const median = (values) =>
  [...values].sort((a, b) => a - b)[values.length >> 1];

for (const name of ["raw", "zlib", "zrle"]) {
  const bytes = readFileSync(join(directory, `qemu-${name}.rfb`));
  const times = [];
  let client;
  let lastServer;
  for (let run = 0; run < runs; run += 1) {
    const server = createFakeRfbServer({
      qemuLike: true,
      width: info.desktop.width,
      height: info.desktop.height,
    });
    client = await RfbClient.connect(server.connect());
    await server.waitForClients();
    const before = client.updateCount;
    const start = performance.now();
    server.sendRaw(bytes);
    while (client.updateCount === before)
      await new Promise((r) => setImmediate(r));
    await client.settled({ quietMs: 1, timeoutMs: 10_000 });
    times.push(performance.now() - start);
    if (run < runs - 1) {
      await client.close();
      await server.close();
    } else {
      lastServer = server;
    }
  }
  console.log(
    `decode ${name}: median ${median(times).toFixed(2)} ms over ${runs} runs`,
  );
  const encodeTimes = [];
  for (let run = 0; run < 5; run += 1) {
    const start = performance.now();
    await client.screenshot();
    encodeTimes.push(performance.now() - start);
  }
  console.log(
    `png ${info.desktop.width}x${info.desktop.height} (${name}): median ${median(encodeTimes).toFixed(2)} ms`,
  );
  await client.close();
  await lastServer.close();
}

// Synthetic full 1280x800 frame: per 64x64 tile, alternating packed-palette, plain-RLE and raw tiles.
{
  const { Framebuffer } = await import("../dist/framebuffer.js");
  const { decodeZrle } = await import("../dist/zrle.js");
  const width = 1280;
  const height = 800;
  const parts = [];
  let n = 0;
  for (let y = 0; y < height; y += 64) {
    for (let x = 0; x < width; x += 64) {
      const w = Math.min(64, width - x);
      const h = Math.min(64, height - y);
      const kind = n++ % 3;
      if (kind === 0) {
        parts.push(Buffer.from([4, 1, 2, 3, 9, 8, 7, 5, 5, 5, 1, 1, 1]));
        const rowBytes = Math.ceil(w / 4);
        parts.push(Buffer.alloc(rowBytes * h, 0x01));
      } else if (kind === 1) {
        parts.push(Buffer.from([0x80]));
        let left = w * h;
        while (left > 0) {
          const run = Math.min(left, 300);
          const extra = run - 1;
          parts.push(Buffer.from([1, 2, 3]));
          const lens = [];
          let r = extra;
          while (r >= 255) {
            lens.push(255);
            r -= 255;
          }
          lens.push(r);
          parts.push(Buffer.from(lens));
          left -= run;
        }
      } else {
        parts.push(Buffer.from([0]));
        const raw = Buffer.alloc(w * h * 3);
        for (let i = 0; i < raw.length; i += 1) raw[i] = i & 0xff;
        parts.push(raw);
      }
    }
  }
  const data = Buffer.concat(parts);
  const framebuffer = new Framebuffer();
  framebuffer.resize(width, height);
  const times = [];
  for (let i = 0; i < 30; i += 1) {
    const start = performance.now();
    decodeZrle(framebuffer, { x: 0, y: 0, width, height }, data);
    times.push(performance.now() - start);
  }
  console.log(
    `decodeZrle synthetic ${width}x${height}: median ${median(times).toFixed(2)} ms`,
  );
  const png = [];
  const { encodePng } = await import("../dist/png.js");
  for (let i = 0; i < 5; i += 1) {
    const start = performance.now();
    await Promise.resolve(encodePng(width, height, framebuffer.data));
    png.push(performance.now() - start);
  }
  console.log(
    `encodePng synthetic ${width}x${height}: median ${median(png).toFixed(2)} ms`,
  );
}
