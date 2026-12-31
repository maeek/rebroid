import { test } from "vitest";
import assert from "node:assert/strict";
import type { ScrcpyPacket } from "./scrcpy-packet-parser";
import type { ScrcpyAudioPacket } from "./scrcpy.types";
import { BoundedAudioQueue, GopAwareVideoQueue } from "./scrcpy-media-queue";

const packet = (
  timestampUs: bigint,
  overrides: Partial<ScrcpyPacket> = {},
): ScrcpyPacket => ({
  data: Buffer.from([Number(timestampUs % 256n)]),
  timestampUs,
  config: false,
  keyFrame: false,
  ...overrides,
});

const audioPacket = (timestampUs: bigint): ScrcpyAudioPacket => ({
  data: Buffer.from([1]),
  timestampUs,
  config: false,
});

const nextTurn = () => new Promise<void>((resolve) => setImmediate(resolve));
const wait = (milliseconds: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, milliseconds));

test("drops a congested GOP and resumes with cached config plus an IDR", async () => {
  const written: Array<{ timestampUs: bigint; config: boolean; gap: boolean }> =
    [];
  let releaseFirst!: () => void;
  const firstWrite = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });
  let writes = 0;
  const queue = new GopAwareVideoQueue(
    async (value, gap) => {
      written.push({
        timestampUs: value.timestampUs,
        config: value.config,
        gap,
      });
      writes += 1;
      if (writes === 1) {
        await firstWrite;
      }
    },
    () => undefined,
  );

  queue.push(packet(0n, { config: true }));
  queue.push(packet(1_000n, { keyFrame: true }));
  queue.push(packet(17_667n));
  queue.push(packet(34_334n));
  queue.push(packet(51_001n));
  queue.push(packet(67_668n));

  assert.equal(queue.snapshot().awaitingKeyFrame, true);
  assert.ok(queue.snapshot().droppedFrames >= 4);

  releaseFirst();
  await nextTurn();
  queue.push(packet(84_335n, { keyFrame: true }));
  await nextTurn();

  assert.deepEqual(
    written.slice(-2).map(({ config, gap }) => ({ config, gap })),
    [
      { config: true, gap: true },
      { config: false, gap: true },
    ],
  );
  assert.equal(queue.snapshot().awaitingKeyFrame, false);
});

test("uses PTS span as a latency bound even below three frames", async () => {
  let releaseFirst!: () => void;
  const firstWrite = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });
  let writes = 0;
  const queue = new GopAwareVideoQueue(
    async () => {
      writes += 1;
      if (writes === 1) {
        await firstWrite;
      }
    },
    () => undefined,
  );

  queue.push(packet(0n, { keyFrame: true }));
  queue.push(packet(10_000n));
  queue.push(packet(100_000n));

  assert.equal(queue.snapshot().awaitingKeyFrame, true);
  releaseFirst();
  await nextTurn();
});

test("short video bursts remain bounded by frame count, bytes and PTS", () => {
  for (const [queuedCount, nextBytes, nextPts] of [
    [5, 1, 6n],
    [3, 512 * 1024, 4n],
    [3, 1, 75_002n],
  ] as const) {
    let release!: () => void;
    const write = new Promise<void>((resolve) => {
      release = resolve;
    });
    const queue = new GopAwareVideoQueue(
      () => write,
      () => undefined,
      { allowShortVideoBursts: true },
    );
    try {
      queue.push(packet(0n, { keyFrame: true }));
      for (let i = 1; i <= queuedCount; i++) queue.push(packet(BigInt(i)));
      assert.equal(queue.snapshot().queuedFrames, queuedCount);
      const overflow = queue.push(
        packet(nextPts, { data: Buffer.alloc(nextBytes) }),
      );
      assert.equal(overflow?.needsKeyFrame(), true);
    } finally {
      queue.close();
      release();
    }
  }
});

test("fails recovery only after delta-frame PTS advances past the limit", async () => {
  let releaseFirst!: () => void;
  const firstWrite = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });
  const recoveryErrors: Error[] = [];
  let writes = 0;
  const queue = new GopAwareVideoQueue(
    async () => {
      writes += 1;
      if (writes === 1) {
        await firstWrite;
      }
    },
    () => undefined,
    {
      keyFrameRecoveryTimeoutMs: 5,
      onRecoveryTimeout: (error) => recoveryErrors.push(error),
    },
  );

  queue.push(packet(0n, { keyFrame: true }));
  queue.push(packet(10_000n));
  queue.push(packet(100_000n));
  await wait(20);

  assert.equal(recoveryErrors.length, 0);
  queue.push(packet(106_000n));

  assert.equal(recoveryErrors.length, 1);
  assert.match(recoveryErrors[0]!.message, /PTS advanced/);
  let pushError: Error | undefined;
  queue.push(packet(120_000n, { keyFrame: true }), (error) => {
    pushError = error;
  });
  assert.match(pushError?.message ?? "", /media queue is closed/);
  releaseFirst();
  await nextTurn();
});

test("marks the first retained audio packet after latency trimming", async () => {
  const written: Array<{ timestampUs: bigint; discontinuity: boolean }> = [];
  let releaseFirst!: () => void;
  const firstWrite = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });
  let writes = 0;
  const queue = new BoundedAudioQueue(async (value, discontinuity) => {
    written.push({ timestampUs: value.timestampUs, discontinuity });
    writes += 1;
    if (writes === 1) {
      await firstWrite;
    }
  });

  queue.push(audioPacket(0n));
  queue.push(audioPacket(20_000n));
  queue.push(audioPacket(340_000n));
  releaseFirst();
  await nextTurn();

  assert.deepEqual(written, [
    { timestampUs: 0n, discontinuity: false },
    { timestampUs: 340_000n, discontinuity: true },
  ]);
  assert.ok(queue.snapshot().droppedFrames >= 1);
});

test("an audio consumer that stalls briefly still receives every frame", async () => {
  const written: bigint[] = [];
  let releaseFirst!: () => void;
  const firstWrite = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });
  const queue = new BoundedAudioQueue(async (value) => {
    written.push(value.timestampUs);
    if (written.length === 1) {
      await firstWrite;
    }
  });

  // A 200 ms event-loop or pipe stall: ten 20 ms frames arrive while the
  // first write is still pending. Dropping them would be audible; the
  // receiver catches up on its own once they arrive.
  const sent: bigint[] = [];
  for (let frame = 0n; frame <= 10n; frame += 1n) {
    sent.push(frame * 20_000n);
    queue.push(audioPacket(frame * 20_000n));
  }
  releaseFirst();
  await nextTurn();

  assert.deepEqual(written, sent);
  assert.equal(queue.snapshot().droppedFrames, 0);
});

test("marks the first retained audio packet after video resync", async () => {
  const written: Array<{ timestampUs: bigint; discontinuity: boolean }> = [];
  let releaseFirst!: () => void;
  const firstWrite = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });
  let writes = 0;
  const queue = new BoundedAudioQueue(async (value, discontinuity) => {
    written.push({ timestampUs: value.timestampUs, discontinuity });
    writes += 1;
    if (writes === 1) {
      await firstWrite;
    }
  });

  queue.push(audioPacket(0n));
  queue.push(audioPacket(20_000n));
  queue.push(audioPacket(80_000n));
  queue.discardBefore(50_000n);
  releaseFirst();
  await nextTurn();

  assert.deepEqual(written, [
    { timestampUs: 0n, discontinuity: false },
    { timestampUs: 80_000n, discontinuity: true },
  ]);
  assert.ok(queue.snapshot().droppedFrames >= 1);
});

test("a consumer completion that throws neither stalls nor escapes the drain", async (t) => {
  const rejections: unknown[] = [];
  const onRejection = (reason: unknown) => rejections.push(reason);
  process.on("unhandledRejection", onRejection);
  t.onTestFinished(() => void process.off("unhandledRejection", onRejection));
  const written: bigint[] = [];
  const queue = new GopAwareVideoQueue(
    async (value) => {
      written.push(value.timestampUs);
    },
    () => undefined,
  );
  queue.push(packet(0n, { config: true }));
  queue.push(packet(1_000n, { keyFrame: true }), () => {
    throw new Error("consumer close failed");
  });
  queue.push(packet(17_667n));
  await wait(10);
  assert.deepEqual(written, [0n, 1_000n, 17_667n]);

  const failing = new GopAwareVideoQueue(
    async () => {
      throw new Error("socket write failed");
    },
    () => undefined,
  );
  failing.push(packet(0n, { config: true }));
  failing.push(packet(1_000n, { keyFrame: true }), () => {
    throw new Error("consumer close failed");
  });
  await wait(10);
  assert.deepEqual(rejections, []);
});
