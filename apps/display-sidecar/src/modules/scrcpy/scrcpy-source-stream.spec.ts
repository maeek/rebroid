import { test, vi } from "vitest";
import assert from "node:assert/strict";
import type { ScrcpyPacket } from "./scrcpy-packet-parser";
import { ScrcpySourceStream } from "./scrcpy-source-stream";
import type { ScrcpyMediaSink } from "./scrcpy.types";
import { QueuedScrcpyMediaSink } from "./scrcpy-media-sink";

function fakeSink() {
  let open = true;
  const video: ScrcpyPacket[] = [];
  const closeListeners: Array<() => void> = [];
  const sink: ScrcpyMediaSink = {
    isOpen: () => open,
    onClose: (listener) => closeListeners.push(() => listener()),
    sendStatus: () => undefined,
    writeVideo: (packet, done) => {
      video.push(packet);
      done?.();
    },
    writeAudio: (_packet, done) => done?.(),
    snapshot: () => ({
      sourceVideoFrames: video.filter((packet) => !packet.config).length,
      video: {
        queuedFrames: 0,
        queuedBytes: 0,
        queueDepthMs: 0,
        droppedFrames: 0,
        awaitingKeyFrame: false,
      },
      audio: {
        queuedFrames: 0,
        queuedBytes: 0,
        queueDepthMs: 0,
        droppedFrames: 0,
        awaitingKeyFrame: false,
      },
    }),
    close: () => {
      if (!open) return;
      open = false;
      for (const listener of closeListeners) listener();
    },
  };
  return { sink, video };
}

const packet = (
  timestampUs: bigint,
  overrides: Partial<ScrcpyPacket> = {},
): ScrcpyPacket => ({
  data: Buffer.from([1, 2, 3]),
  timestampUs,
  config: false,
  keyFrame: false,
  ...overrides,
});

test("one failed consumer does not close another consumer", async () => {
  const source = new ScrcpySourceStream(
    () => undefined,
    () => undefined,
    () => true,
  );
  const first = fakeSink();
  const second = fakeSink();
  const firstAttachment = source.attach(first.sink);
  source.attach(second.sink);

  first.sink.close(1011, "failed");
  await firstAttachment.closed;
  source.writeVideo(packet(1_000n, { keyFrame: true }));

  assert.equal(source.consumerCount(), 1);
  assert.equal(second.video.length, 1);
  assert.equal(source.isOpen(), true);
});

test("reattachment inherits the remaining reset window until the reset completes", (t) => {
  vi.useFakeTimers({ toFake: ["Date"], now: 10_000 });
  const source = new ScrcpySourceStream(
    () => undefined,
    () => undefined,
    () => true,
  );
  t.onTestFinished(() => source.close());
  const first = { ...fakeSink().sink, setVideoReset: vi.fn() };
  source.attach(first);
  const reset = { generation: 1, deadlineMs: 13_000 };
  source.setVideoReset(reset);
  assert.deepEqual(first.setVideoReset.mock.calls[0], [reset]);

  vi.advanceTimersByTime(2_850);
  const late = { ...fakeSink().sink, setVideoReset: vi.fn() };
  source.attach(late);
  assert.deepEqual(late.setVideoReset.mock.calls[0], [reset]);

  source.setVideoReset();
  assert.deepEqual(first.setVideoReset.mock.calls[1], [undefined]);
  assert.deepEqual(late.setVideoReset.mock.calls[1], [undefined]);
  const recovered = { ...fakeSink().sink, setVideoReset: vi.fn() };
  source.attach(recovered);
  assert.equal(recovered.setVideoReset.mock.calls.length, 0);
});

for (const liveKeyFrame of [false, true]) {
  test(liveKeyFrame ? "live IDR" : "live delta", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let resets = 0;
    const source = new ScrcpySourceStream(
      () => undefined,
      () => undefined,
      () => {
        resets += 1;
        return true;
      },
    );
    source.writeVideo(packet(0n, { config: true }));
    source.writeVideo(packet(1_000n, { keyFrame: true }));
    source.writeVideo(packet(17_667n));
    source.writeVideo(packet(34_334n));

    let releaseWrite!: () => void;
    const writeBlocked = new Promise<void>((resolve) => {
      releaseWrite = resolve;
    });
    const sink = new QueuedScrcpyMediaSink({
      isOpen: () => true,
      onClose: () => undefined,
      writeStatus: () => undefined,
      writeVideo: () => writeBlocked,
      writeAudio: async () => undefined,
      close: () => undefined,
    });
    const attachment = source.attach(sink);
    try {
      assert.equal(resets, 0);
      source.writeVideo(packet(51_001n, { keyFrame: liveKeyFrame }));
      await Promise.resolve();
      assert.equal(sink.snapshot().video.awaitingKeyFrame, !liveKeyFrame);
      assert.equal(resets, 0);
      vi.advanceTimersByTime(1000);
      assert.equal(resets, liveKeyFrame ? 0 : 1);
    } finally {
      attachment.detach();
      releaseWrite();
    }
  });
}

test("clipboard status reaches only the permitted browser consumer", () => {
  const source = new ScrcpySourceStream(
    () => undefined,
    () => undefined,
    () => true,
  );
  const attach = (allowClipboard: boolean) => {
    const statuses: string[] = [];
    const sink = new QueuedScrcpyMediaSink({
      allowClipboard,
      isOpen: () => true,
      onClose: () => undefined,
      writeStatus: (message) => statuses.push(message),
      writeVideo: async () => undefined,
      writeAudio: async () => undefined,
      close: () => undefined,
    });
    return { statuses, sink, attachment: source.attach(sink) };
  };
  const allowed = attach(true);
  const denied = attach(false);
  try {
    const clipboard = { type: "clipboard", text: "dummy clipboard value" };
    const ready = { type: "ready" };
    source.sendStatus(clipboard);
    source.sendStatus(ready);
    assert.deepEqual(allowed.statuses, [
      JSON.stringify(clipboard),
      JSON.stringify(ready),
    ]);
    assert.deepEqual(denied.statuses, [JSON.stringify(ready)]);
  } finally {
    for (const consumer of [allowed, denied]) {
      consumer.attachment.detach();
      consumer.sink.close();
    }
  }
});

test("a cached IDR answers a replacement offer while an oversized GOP needs a fresh IDR for media", async () => {
  let resets = 0;
  const source = new ScrcpySourceStream(
    () => undefined,
    () => undefined,
    () => {
      resets += 1;
      return true;
    },
  );
  source.writeVideo(
    packet(0n, {
      config: true,
      data: Buffer.from("000000016742e01f0000000168ce06e2", "hex"),
    }),
  );
  source.writeVideo(packet(1_000n, { keyFrame: true }));
  const first = source.attach(fakeSink().sink, { mode: "bootstrap" });
  const bootstrap = await first.awaitVideoBootstrap();
  for (let i = 1n; i <= 4n; i += 1n) {
    source.writeVideo(packet(1_000n + i * 16_667n));
  }

  const replacement = source.attach(fakeSink().sink, { mode: "bootstrap" });
  assert.equal(
    (await replacement.awaitVideoBootstrap()).keyFrameTimestampUs,
    1_000n,
  );
  assert.equal(resets, 0, "signaling can reuse the cached IDR");

  const peer = fakeSink();
  assert.ok(bootstrap.attachMedia(peer.sink));
  assert.deepEqual(
    peer.video.map(({ timestampUs }) => timestampUs),
    [0n],
  );
  assert.equal(
    resets,
    1,
    "media needs a fresh IDR after the GOP outgrew replay limits",
  );
});

test("rotation carries new parameter sets and IDRs on the negotiated peer until the codec is incompatible", async () => {
  const source = new ScrcpySourceStream(
    () => undefined,
    () => undefined,
    () => true,
  );
  const portrait = Buffer.from(
    "000000016742c033d900440127e59f0110000003001000000780f18324800000000168cb83cb20",
    "hex",
  );
  const landscape = Buffer.from(
    "000000016742c032d90024c089e7970110000003001000000303c0f18324800000000168cb83cb20",
    "hex",
  );
  const bootstrapConsumer = fakeSink();
  const attachment = source.attach(bootstrapConsumer.sink);
  source.writeVideo(packet(10n, { config: true, data: portrait }));
  source.writeVideo(packet(20n, { keyFrame: true }));
  const bootstrap = await attachment.awaitVideoBootstrap();

  const peer = fakeSink();
  const other = fakeSink();
  source.attach(other.sink);
  const media = bootstrap.attachMedia(peer.sink);
  assert.ok(media);
  assert.deepEqual(
    peer.video.map(({ timestampUs }) => timestampUs),
    [10n, 20n],
  );

  source.writeVideo(packet(30n, { config: true, data: portrait }));
  assert.equal(bootstrap.isCurrent(), true);
  const betweenConfigAndIdr = fakeSink();
  assert.ok(bootstrap.attachMedia(betweenConfigAndIdr.sink));
  assert.deepEqual(
    betweenConfigAndIdr.video.map(({ timestampUs }) => timestampUs),
    [30n],
    "identical SPS/PPS still invalidates the previous GOP",
  );
  source.writeVideo(packet(40n, { keyFrame: true }));
  assert.equal(peer.sink.isOpen(), true);
  for (const [timestamp, configuration] of [
    [50n, landscape],
    [70n, portrait],
  ] as const) {
    source.writeVideo(packet(timestamp, { config: true, data: configuration }));
    source.writeVideo(packet(timestamp + 1n, { keyFrame: true }));
    assert.equal(peer.sink.isOpen(), true);
    assert.deepEqual(peer.video.at(-2)?.data, configuration);
    assert.equal(peer.video.at(-1)?.keyFrame, true);
    assert.equal(
      bootstrap.isCurrent(),
      false,
      "pending offers remain generation-fenced",
    );
  }
  const higherLevel = Buffer.from(portrait);
  higherLevel[7] = 0x34;
  source.writeVideo(packet(90n, { config: true, data: higherLevel }));
  await media.closed;
  assert.equal(peer.sink.isOpen(), false);
  assert.equal(peer.video.at(-1)?.timestampUs, 71n);
  assert.equal(other.video.at(-1)?.timestampUs, 90n);
  assert.equal(source.isOpen(), true);
});

test("closing the source closes every consumer even when one close throws", () => {
  const source = new ScrcpySourceStream(
    () => undefined,
    () => undefined,
    () => true,
  );
  const failing = fakeSink();
  const healthy = fakeSink();
  failing.sink.close = () => {
    throw new RangeError("The message must not be greater than 123 bytes");
  };
  source.attach(failing.sink);
  source.attach(healthy.sink);
  let listenerRan = false;
  source.onClose(() => {
    listenerRan = true;
  });

  assert.doesNotThrow(() => source.close(1011, "device offline"));
  assert.equal(healthy.sink.isOpen(), false);
  assert.equal(source.consumerCount(), 0);
  assert.equal(listenerRan, true);
});
