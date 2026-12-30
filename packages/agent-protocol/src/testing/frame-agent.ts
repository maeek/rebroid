import { randomUUID } from "node:crypto";
import type { TLSSocket } from "node:tls";

/** HTTP/2 written by hand, for an agent that sends what Node's server refuses to. */

const PREFACE_BYTES = 24;
const DATA = 0;
const HEADERS = 1;
const SETTINGS = 4;
const PUSH_PROMISE = 5;
const END_STREAM = 1;
const END_HEADERS = 4;

export const frame = (
  type: number,
  flags: number,
  streamId: number,
  payload: Buffer = Buffer.alloc(0),
): Buffer => {
  const head = Buffer.alloc(9);
  head.writeUIntBE(payload.length, 0, 3);
  head.writeUInt8(type, 3);
  head.writeUInt8(flags, 4);
  head.writeUInt32BE(streamId, 5);
  return Buffer.concat([head, payload]);
};

export const dataFrame = (streamId: number, payload: Buffer): Buffer =>
  frame(DATA, 0, streamId, payload);

export const responseFrame = (streamId: number): Buffer => {
  const now = String(Date.now());
  const name = "rebroid-now";
  return frame(
    HEADERS,
    END_HEADERS,
    streamId,
    Buffer.concat([
      // `:status: 200` of the static table, then a literal header.
      Buffer.from([0x88, 0x00, name.length]),
      Buffer.from(name),
      Buffer.from([now.length]),
      Buffer.from(now),
    ]),
  );
};

/** Promises stream 2 on `streamId`, with the header `:method: GET`. */
export const pushFrame = (streamId: number): Buffer =>
  frame(PUSH_PROMISE, END_HEADERS, streamId, Buffer.from([0, 0, 0, 2, 0x82]));

/** Answers `agent.hello` and `agent.describe` on a raw socket, then hands every request to `onRequest`. */
export const startFrameAgent = (
  socket: TLSSocket,
  onRequest: (streamId: number) => void,
): void => {
  let received: Buffer = Buffer.alloc(0);
  let isPrefaceRead = false;
  let requests = 0;
  socket.write(frame(SETTINGS, 0, 0));
  socket.on("data", (chunk: Buffer) => {
    received = Buffer.concat([received, chunk]);
    if (!isPrefaceRead) {
      if (received.length < PREFACE_BYTES) return;
      received = received.subarray(PREFACE_BYTES);
      isPrefaceRead = true;
    }
    while (received.length >= 9) {
      const length = received.readUIntBE(0, 3);
      if (received.length < 9 + length) return;
      const type = received.readUInt8(3);
      const flags = received.readUInt8(4);
      const streamId = received.readUInt32BE(5);
      received = received.subarray(9 + length);
      if (type === SETTINGS && flags === 0) socket.write(frame(SETTINGS, 1, 0));
      if (type !== HEADERS) continue;
      requests += 1;
      if (requests > 2) {
        onRequest(streamId);
        continue;
      }
      const result =
        requests === 1
          ? { protocol: 1, version: "v1", instance: randomUUID() }
          : { operations: {} };
      socket.write(responseFrame(streamId));
      socket.write(
        frame(
          DATA,
          END_STREAM,
          streamId,
          Buffer.from(JSON.stringify({ result })),
        ),
      );
    }
  });
};
