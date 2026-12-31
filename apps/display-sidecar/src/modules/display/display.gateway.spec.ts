import { test, vi } from "vitest";
import assert from "node:assert/strict";
import { NotFoundException } from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import { WebSocket } from "ws";
import type { ScrcpyStreamOptions } from "../scrcpy/scrcpy.types";
import { DisplayGateway } from "./display.gateway";

test("WebSocket streaming uses the interactive profile when options are omitted", async () => {
  const attached: ScrcpyStreamOptions[] = [];
  const gateway = new DisplayGateway(
    {
      assertCapability: () => undefined,
    } as never,
    {
      awaitProfileChange: async () => undefined,
      attachStream: (options: ScrcpyStreamOptions) => {
        attached.push(options);
        return { closed: Promise.resolve(), detach: () => undefined };
      },
    } as never,
    {
      admit: async () => ({
        session: { udid: "fixture", capabilities: ["video"] },
        watch: () => () => undefined,
      }),
    } as never,
  );
  const client = {
    readyState: WebSocket.OPEN,
    on: () => undefined,
    close: () => undefined,
  } as unknown as WebSocket;
  await gateway.handleConnection(client, {
    url: "/rebroid/display/stream?sessionId=fixture&audio=1",
  } as IncomingMessage);

  assert.equal(attached.length, 1);
  assert.equal(attached[0]?.audio, false);
  const { maxSize, maxFps, bitrate, iFrameInterval } = attached[0]!;
  assert.deepEqual(
    { maxSize, maxFps, bitrate, iFrameInterval },
    { maxSize: 0, maxFps: 60, bitrate: 16_000_000, iFrameInterval: 1 },
  );
});

test("a viewer that joins a stream with other settings is told and gets no sound it did not ask for", async () => {
  const sent: unknown[] = [];
  const gateway = new DisplayGateway(
    { assertCapability: () => undefined } as never,
    {
      awaitProfileChange: async () => undefined,
      attachStream: ({ sink }: ScrcpyStreamOptions) => ({
        closed: new Promise<void>((resolve) => {
          setImmediate(() =>
            sink.writeAudio(
              {
                timestampUs: 0n,
                config: false,
                data: Buffer.alloc(4),
              } as never,
              () => resolve(),
            ),
          );
        }),
        detach: () => undefined,
        sharedProfile: { bitrate: 16_000_000, audio: true },
      }),
    } as never,
    {
      admit: async () => ({
        session: { udid: "fixture", capabilities: ["video", "audio"] },
        watch: () => () => undefined,
      }),
    } as never,
  );
  const client = {
    readyState: WebSocket.OPEN,
    bufferedAmount: 0,
    on: () => undefined,
    close: () => undefined,
    send: (data: unknown, _options?: object, callback?: () => void) => {
      sent.push(typeof data === "string" ? JSON.parse(data) : data);
      callback?.();
    },
  } as unknown as WebSocket;
  await gateway.handleConnection(client, {
    url: "/rebroid/display/stream?sessionId=fixture&bitrate=2000000&audio=0",
  } as IncomingMessage);
  assert.deepEqual(sent, [
    { type: "profile-shared", bitrate: 16_000_000, audio: true },
  ]);
});

test("WebSocket streaming distinguishes an expired session from transport failure", async () => {
  const gateway = new DisplayGateway(
    {} as never,
    {
      awaitProfileChange: async () => undefined,
      attachStream: () => assert.fail("attached with an expired session"),
    } as never,
    {
      admit: () => {
        throw new NotFoundException("Display session not found.");
      },
    } as never,
  );
  const closeCodes: number[] = [];
  const client = {
    readyState: WebSocket.OPEN,
    close: (code: number) => closeCodes.push(code),
  } as unknown as WebSocket;
  await gateway.handleConnection(client, {
    url: "/rebroid/display/stream?sessionId=expired",
  } as IncomingMessage);
  assert.deepEqual(closeCodes, [4404]);
});

for (const [bufferedAmount, burstSize, backpressured] of [
  [0, 6, false],
  [32_000, 10, false],
  [96_000, 6, false],
  [96_000, 10, true],
] as const) {
  test(`WebSocket handles ${burstSize} frames with ${bufferedAmount} buffered bytes`, async () => {
    const callbacks: (() => void)[] = [];
    const delivered: number[] = [];
    let dropped = 0;
    let framesSent = 0;
    const gateway = new DisplayGateway(
      { assertCapability: () => undefined } as never,
      {
        awaitProfileChange: async () => undefined,
        attachStream({ sink }: ScrcpyStreamOptions) {
          const closed = (async () => {
            try {
              for (let burst = 0; burst < 10; burst++) {
                for (let offset = 0; offset < burstSize; offset++) {
                  const index = burst * burstSize + offset;
                  sink.writeVideo(
                    {
                      timestampUs: BigInt(index * 16_667),
                      config: false,
                      keyFrame: offset === 0,
                      data: Buffer.alloc(32_000, index),
                    },
                    (error, written) => {
                      assert.ifError(error);
                      if (written) delivered.push(index);
                    },
                  );
                }
                while (callbacks.length > 0) {
                  callbacks.splice(0).forEach((callback) => callback());
                  await new Promise<void>((resolve) => setImmediate(resolve));
                }
              }
              dropped = sink.snapshot().video.droppedFrames;
            } finally {
              sink.close();
            }
          })();
          return { closed, detach: () => undefined };
        },
      } as never,
      {
        admit: async () => ({
          session: { udid: "fixture", capabilities: ["video"] },
          watch: () => () => undefined,
        }),
      } as never,
    );
    const client = {
      readyState: WebSocket.OPEN,
      bufferedAmount,
      on: () => undefined,
      close: () => undefined,
      send(_data: Buffer, _options: object, callback: () => void) {
        framesSent++;
        callbacks.push(callback);
      },
    } as unknown as WebSocket;
    await gateway.handleConnection(client, {
      url: "/rebroid/display/stream?sessionId=fixture",
    } as IncomingMessage);
    if (backpressured) {
      assert.deepEqual(
        { framesSent, dropped },
        { framesSent: 10, dropped: 10 * (burstSize - 1) },
      );
      assert.deepEqual(
        delivered,
        Array.from({ length: 10 }, (_, i) => i * burstSize),
      );
      return;
    }
    assert.deepEqual(
      { framesSent, dropped },
      { framesSent: burstSize * 10, dropped: 0 },
    );
    assert.deepEqual(
      delivered,
      Array.from({ length: burstSize * 10 }, (_, i) => i),
    );
  });
}

test("a viewer that falls behind skips to a key frame after it caught up", async (t) => {
  vi.useFakeTimers({ toFake: ["Date"], now: 0 });
  const received: number[] = [];
  let report!: (data: Buffer, isBinary: boolean) => void;
  const turn = () => new Promise<void>((resolve) => setImmediate(resolve));
  const gateway = new DisplayGateway(
    { assertCapability: () => undefined } as never,
    {
      awaitProfileChange: async () => undefined,
      attachStream({ sink }: ScrcpyStreamOptions) {
        const closed = (async () => {
          const acknowledge = () =>
            report(
              Buffer.from(
                JSON.stringify({
                  type: "video-received",
                  sequence: received.length - 1,
                }),
              ),
              false,
            );
          // 60 frames per second with a key frame every second.
          for (let frame = 0; frame < 300; frame++) {
            sink.writeVideo({
              timestampUs: BigInt(frame * 16_667),
              config: false,
              keyFrame: frame % 60 === 0,
              data: Buffer.from([frame >> 8, frame & 0xff]),
            });
            // Reports stop for frames 60 to 199, as on a link that is too slow.
            if (frame < 60 || frame >= 200) acknowledge();
            vi.advanceTimersByTime(17);
            await turn();
          }
          sink.close();
        })();
        return { closed, detach: () => undefined };
      },
    } as never,
    {
      admit: async () => ({
        session: { udid: "fixture", capabilities: ["video"] },
        watch: () => () => undefined,
      }),
    } as never,
  );
  const client = {
    readyState: WebSocket.OPEN,
    bufferedAmount: 0,
    on: (_event: string, listener: typeof report) => (report = listener),
    close: () => undefined,
    send(data: Buffer | string, _options: object, callback?: () => void) {
      if (typeof data === "string") return;
      received.push(data.readUInt16BE(data.byteLength - 2));
      callback?.();
    },
  } as unknown as WebSocket;
  await gateway.handleConnection(client, {
    url: "/rebroid/display/stream?sessionId=fixture",
  } as IncomingMessage);

  const gap = received.findIndex(
    (frame, index) => index > 0 && frame !== received[index - 1]! + 1,
  );
  // About one second of unseen video was sent, then nothing until the reports resumed.
  assert.ok(received[gap - 1]! >= 115 && received[gap - 1]! <= 125);
  assert.ok(received[gap]! >= 180);
  assert.equal(received[gap]! % 60, 0);
  assert.equal(received.at(-1), 299);
});
