import assert from "node:assert/strict";
import { NotFoundException } from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import test from "node:test";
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

test("WebSocket streaming distinguishes an expired session from transport failure", async () => {
  const gateway = new DisplayGateway(
    {} as never,
    {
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

for (const backpressured of [false, true]) {
  test(
    backpressured
      ? "WebSocket bounds queued video when the socket has pending writes"
      : "WebSocket relays bursts in order while the socket has write capacity",
    async () => {
      const callbacks: (() => void)[] = [];
      const delivered: number[] = [];
      let dropped = 0;
      let framesSent = 0;
      const gateway = new DisplayGateway(
        { assertCapability: () => undefined } as never,
        {
          attachStream({ sink }: ScrcpyStreamOptions) {
            const closed = (async () => {
              try {
                for (let burst = 0; burst < 10; burst++) {
                  for (let offset = 0; offset < 6; offset++) {
                    const index = burst * 6 + offset;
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
        bufferedAmount: backpressured ? 32_000 : 0,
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
          { framesSent: 10, dropped: 50 },
        );
        assert.deepEqual(
          delivered,
          Array.from({ length: 10 }, (_, i) => i * 6),
        );
        return;
      }
      assert.deepEqual({ framesSent, dropped }, { framesSent: 60, dropped: 0 });
      assert.deepEqual(
        delivered,
        Array.from({ length: 60 }, (_, i) => i),
      );
    },
  );
}
