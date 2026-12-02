// Build the sidecar, then run with "activity" or "websocket" and session counts.
import assert from "node:assert/strict";
import { once } from "node:events";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { WebSocket, WebSocketServer } from "ws";

const require = createRequire(import.meta.url);
const dist = resolve(
  process.env.SIDECAR_BENCH_DIST ??
    fileURLToPath(new URL("../dist", import.meta.url)),
);
const { DisplaySessionService } = require(
  dist + "/modules/display/display-session.service.js",
);
const { DisplayGateway } = require(
  dist + "/modules/display/display.gateway.js",
);
const { ScrcpySourceStream } = require(
  dist + "/modules/scrcpy/scrcpy-source-stream.js",
);
const percentile = (values, p) =>
  values.toSorted((a, b) => a - b)[Math.ceil(p * values.length) - 1];

async function within(promise, message) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), 5000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function directory(count) {
  const service = new DisplaySessionService({
    sessionMaxActive: count,
    sessionTtlSeconds: 900,
    sessionMaxLifetimeSeconds: 3600,
  });
  const ids = Array.from(
    { length: count },
    (_, i) => service.create({ udid: "device-" + i }).id,
  );
  return { service, ids };
}

function activity(count) {
  const { service, ids } = directory(count);
  const samples = [];
  for (let i = 0; i < 13; i++) {
    const start = performance.now();
    let touches = 0;
    do {
      for (const id of ids) service.touch(id);
      touches += count;
    } while (performance.now() - start < 30);
    if (i >= 4) samples.push(((performance.now() - start) * 1000) / touches);
  }
  assert.equal(service.listInventory().length, count);
  console.log({
    sessions: count,
    microsecondsPerTouch: percentile(samples, 0.5),
  });
}

async function websocket(count) {
  const { service, ids } = directory(count);
  const clients = [];
  const sources = [];
  const receivedByPeer = [];
  const handlers = [];
  let attached;
  const gateway = new DisplayGateway(
    service,
    {
      attachStream({ sink, onActivity }) {
        const source = new ScrcpySourceStream(
          () => {},
          () => {},
          () => false,
        );
        sources.push({ source, onActivity });
        const attachment = source.attach(sink);
        attached();
        return attachment;
      },
    },
    {
      admit: async (id) => ({
        session: service.get(id),
        watch: () => () => {},
      }),
    },
  );
  const server = new WebSocketServer({
    host: "127.0.0.1",
    port: 0,
    perMessageDeflate: false,
  });
  try {
    await once(server, "listening");
    server.on("connection", (peer, request) =>
      handlers.push(gateway.handleConnection(peer, request)),
    );
    let remaining = 0;
    let delivered;
    const config = Buffer.from([0, 0, 0, 1, 0x67]);
    const key = Buffer.alloc(96 * 1024, 0x65);
    const delta = Buffer.alloc(15 * 1024, 0x41);
    const audio = Buffer.from([0xf8, 0xff, 0xfe]);
    for (const id of ids) {
      const ready = new Promise((resolve) => {
        attached = resolve;
      });
      const client = new WebSocket(
        `ws://127.0.0.1:${server.address().port}/rebroid/display/stream?sessionId=${id}&audio=1`,
      );
      clients.push(client);
      const sequences = [0, 0];
      receivedByPeer.push(sequences);
      client.on("message", (data, binary) => {
        if (!binary) return;
        const kind = data[5];
        assert.ok(kind === 1 || kind === 2);
        assert.equal(data.readUInt32BE(8), sequences[kind - 1]++);
        assert.equal(data.readUInt32BE(20), data.length - 24);
        if (--remaining === 0) delivered();
      });
      await within(
        Promise.all([once(client, "open"), ready]),
        "Viewer failed to attach",
      );
    }

    const durations = [];
    let phaseStarted = performance.now();
    for (let i = 0; i < 240; i++) {
      if (i === 60) phaseStarted = performance.now();
      const tick = performance.now();
      const timestampUs = BigInt(Math.round((i * 1_000_000) / 60));
      const keyFrame = i % 60 === 0;
      const hasAudio = i % 6 !== 5;
      remaining = count * (1 + Number(hasAudio) + Number(i === 0));
      const received = new Promise((resolve) => {
        delivered = resolve;
      });
      for (const { source, onActivity } of sources) {
        if (i === 0) {
          onActivity();
          source.writeVideo({
            data: config,
            config: true,
            keyFrame: false,
            timestampUs,
          });
        }
        onActivity();
        source.writeVideo({
          data: keyFrame ? key : delta,
          config: false,
          keyFrame,
          timestampUs,
        });
        if (hasAudio) {
          onActivity();
          source.writeAudio({ data: audio, config: false, timestampUs });
        }
      }
      await within(received, "Incomplete media batch " + i);
      if (i >= 60) durations.push(performance.now() - tick);
      const phaseFrame = i < 60 ? i : i - 60;
      const wait =
        phaseStarted + ((phaseFrame + 1) * 1000) / 60 - performance.now();
      if (wait > 0) await sleep(wait);
    }
    const elapsed = performance.now() - phaseStarted;
    for (const sequences of receivedByPeer)
      assert.deepEqual(sequences, [241, 200]);
    console.log({
      sessions: count,
      fpsPerReceiver: 180_000 / elapsed,
      p95BatchMs: percentile(durations, 0.95),
    });
  } finally {
    for (const client of clients) client.terminate();
    await Promise.all(handlers);
    await new Promise((resolve) => server.close(resolve));
  }
}

const [mode, ...sizes] = process.argv.slice(2);
assert.ok(mode === "activity" || mode === "websocket");
for (const count of sizes.length ? sizes.map(Number) : [1, 64, 256]) {
  assert.ok(Number.isInteger(count) && count > 0);
  if (mode === "activity") activity(count);
  else await websocket(count);
}
