import { test } from "vitest";
import assert from "node:assert/strict";
import { EventEmitter, once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { join } from "node:path";
import {
  encodeRebroidMediaFrame,
  videoMediaFrame,
} from "../scrcpy/scrcpy-media-frame";
import { connectWebrtcBridge } from "./display-webrtc-bridge";
import { QueuedScrcpyMediaSink } from "../scrcpy/scrcpy-media-sink";
import type { WebrtcBridge } from "./display-webrtc-bridge";

test(
  "the private video socket orders reset metadata with unchanged RBD1 frames",
  { timeout: 5_000 },
  async (t) => {
    const directory = await mkdtemp("/tmp/rbd-video-");
    const path = join(directory, "bridge.sock");
    const frame = encodeRebroidMediaFrame(
      videoMediaFrame(
        {
          data: Buffer.from([0, 0, 0, 1, 0x65]),
          timestampUs: 1n,
          config: false,
          keyFrame: true,
        },
        1,
      ),
    );
    const fixture = await readFile(
      join(__dirname, "../../../webrtc-bridge/testdata/rbr1-video-reset.hex"),
      "utf8",
    );
    const [reset, clear] = fixture.trim().split(/\s+/);
    assert.ok(reset && clear);
    const expected = Buffer.concat([
      frame,
      Buffer.from(reset, "hex"),
      frame,
      frame,
      Buffer.from(clear, "hex"),
      frame,
    ]);
    let bridge: WebrtcBridge | undefined;
    const server = createServer();
    t.onTestFinished(async () => {
      bridge?.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await rm(directory, { recursive: true, force: true });
    });
    const received = new Promise<Buffer>((resolve) => {
      server.on("connection", (socket) => {
        let input = Buffer.alloc(0);
        socket.on("data", (chunk) => {
          input = Buffer.concat([input, Buffer.from(chunk)]);
          if (input[16] === 1 && input.length >= expected.length + 17) {
            resolve(input.subarray(17));
          }
        });
      });
    });
    server.listen(path);
    await once(server, "listening");
    bridge = connectWebrtcBridge(path, "00000000-0000-0000-0000-000000000001");
    const allowance = { generation: 3, deadlineMs: 13_000 };
    await bridge.writeVideo(frame);
    await bridge.writeVideo(frame, allowance);
    await bridge.writeVideo(frame, allowance);
    await bridge.writeVideo(frame);
    assert.deepEqual(await received, expected);
  },
);

test(
  "a burst of frames reaches a writable WebRTC socket without a queue reset",
  { timeout: 5000 },
  async (t) => {
    const directory = await mkdtemp("/tmp/rbd-burst-");
    const path = join(directory, "bridge.sock");
    const server = createServer();
    let bridge: WebrtcBridge | undefined;
    t.onTestFinished(async () => {
      bridge?.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await rm(directory, { recursive: true, force: true });
    });
    const frameCount = 8;
    const data = Buffer.alloc(512);
    const packet = { timestampUs: 0n, config: false, keyFrame: true, data };
    const frameSize = encodeRebroidMediaFrame(
      videoMediaFrame(packet, 0, true),
    ).length;
    const events = new EventEmitter();
    const connected = once(events, "video-connected");
    const received = once(events, "burst-received");
    server.on("connection", (socket) => {
      let bytes = 0;
      let prefix = Buffer.alloc(0);
      socket.on("data", (chunk: Buffer) => {
        bytes += chunk.length;
        if (prefix.length < 17)
          prefix = Buffer.concat([prefix, chunk]).subarray(0, 17);
        if (prefix[16] !== 1) return;
        events.emit("video-connected");
        if (bytes >= 17 + frameCount * frameSize) events.emit("burst-received");
      });
    });
    server.listen(path);
    await once(server, "listening");
    const peer = connectWebrtcBridge(
      path,
      "00000000-0000-0000-0000-000000000001",
    );
    bridge = peer;
    await connected;
    const sink = new QueuedScrcpyMediaSink({
      isOpen: () => peer.isOpen(),
      onClose: (listener) => peer.onClose(listener),
      writeVideo: (payload, reset) => peer.writeVideo(payload, reset),
      writeStatus: () => undefined,
      writeAudio: (payload) => peer.writeAudio(payload),
      close: () => peer.close(),
    });
    t.onTestFinished(() => {
      sink.dispose();
    });
    for (let i = 0; i < frameCount; i++) {
      sink.writeVideo({
        ...packet,
        keyFrame: i === 0,
        timestampUs: BigInt(i * 16667),
      });
    }
    assert.equal(sink.snapshot().video.droppedFrames, 0);
    await received;
  },
);
