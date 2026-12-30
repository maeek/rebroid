import { randomUUID } from "node:crypto";
import { once } from "node:events";
import http2, { type ServerHttp2Stream } from "node:http2";
import tls from "node:tls";
import { isMainThread, parentPort, workerData } from "node:worker_threads";
import { channelProtocol } from "../connection";
import { ORCHESTRATOR_NAME } from "../identity";
import {
  MAX_JSON_VALUES,
  MAX_LINE_BYTES,
  MAX_MESSAGE_BYTES,
  MAX_STREAMS,
} from "../limits";
import type { AgentIdentity } from "../types";
import { openTunnel } from "./tunnel";
import {
  dataFrame,
  frame,
  responseFrame,
  startFrameAgent,
} from "./frame-agent";

/**
 * An agent that attacks the orchestrator, in a thread of its own so that its
 * work does not count as the orchestrator's.
 */

export type Attack =
  | "many-values"
  | "endless-replies"
  | "single-bytes"
  | "padded-bytes"
  | "endless-snapshots"
  | "change-flood"
  | "goaway-flood"
  | "window-update-flood"
  | "altsvc-flood";

export interface HostileAgentInput {
  identity: AgentIdentity;
  port: number;
  attack: Attack;
}

/** The largest number of the smallest objects one message may hold. */
const manyValues = (() => {
  const objects = Array.from({ length: MAX_JSON_VALUES / 2 - 2 }, () => "{}");
  return `{"result":[${objects.join(",")}]}`;
})();

const respond = (stream: ServerHttp2Stream) =>
  stream.respond({ ":status": 200, "rebroid-now": String(Date.now()) });

/** Sends `chunk` for as long as the other end takes it. */
const pour = (stream: ServerHttp2Stream, chunk: Buffer) => {
  const fill = () => {
    while (!stream.destroyed && stream.write(chunk));
  };
  respond(stream);
  stream.on("drain", fill);
  fill();
};

/** Replies to every open request, all complete but for the last byte, then ends them together. */
const waiting: ServerHttp2Stream[] = [];
const answerTogether = (stream: ServerHttp2Stream) => {
  respond(stream);
  stream.write(manyValues.slice(0, -1));
  waiting.push(stream);
  if (waiting.length < MAX_STREAMS) return;
  setTimeout(() => {
    for (const held of waiting.splice(0)) held.end("}");
  }, 200);
};

const snapshot = Buffer.from(
  `{"type":"resynced"}\n${`{"type":"machine","machine":"${"x".repeat(MAX_LINE_BYTES - 50)}"}\n`.repeat(MAX_MESSAGE_BYTES / MAX_LINE_BYTES)}`,
);
const changes = Buffer.from("{}\n".repeat(20_000));

const attacks: Partial<Record<Attack, (stream: ServerHttp2Stream) => unknown>> =
  {
    "many-values": answerTogether,
    "endless-replies": (stream) => pour(stream, Buffer.alloc(65_536, "{},")),
    "endless-snapshots": (stream) => pour(stream, snapshot),
    "change-flood": (stream) => pour(stream, changes),
  };

const many = (bytes: Buffer) => Buffer.concat(Array<Buffer>(2_000).fill(bytes));
const byteOf = (streamId: number) => dataFrame(streamId, Buffer.from("1"));

/** What the attacks that need frames Node does not send write over and over. */
const frameAttacks: Partial<Record<Attack, (streamId: number) => Buffer>> = {
  "single-bytes": (streamId) => many(byteOf(streamId)),
  // An unknown frame makes each byte arrive in a full record of its own.
  "padded-bytes": (streamId) =>
    Buffer.concat([byteOf(streamId), frame(0xfa, 0, 0, Buffer.alloc(16_000))]),
  "goaway-flood": () =>
    many(frame(7, 0, 0, Buffer.from([0x7f, 255, 255, 255, 0, 0, 0, 0]))),
  "window-update-flood": () => many(frame(8, 0, 0, Buffer.from([0, 0, 0, 1]))),
  "altsvc-flood": () =>
    many(
      frame(
        10,
        0,
        0,
        Buffer.concat([Buffer.from([0, 9]), Buffer.from('https://ah2=":1"')]),
      ),
    ),
};

const run = async ({ identity, port, attack }: HostileAgentInput) => {
  const socket = tls.connect({
    socket: await openTunnel(port),
    ca: identity.ca,
    cert: identity.certificate,
    key: identity.privateKey,
    servername: ORCHESTRATOR_NAME,
    ALPNProtocols: [channelProtocol("calls")],
  });
  socket.on("error", () => undefined);
  socket.on("close", () => parentPort?.postMessage("closed"));
  await once(socket, "secureConnect");
  const bytesOf = frameAttacks[attack];
  if (bytesOf) {
    startFrameAgent(socket, (streamId) => {
      socket.write(responseFrame(streamId));
      const bytes = bytesOf(streamId);
      const send = () => {
        if (!socket.destroyed) socket.write(bytes, () => setImmediate(send));
      };
      send();
    });
    return;
  }
  const session = http2.performServerHandshake(socket, {
    settings: { maxConcurrentStreams: MAX_STREAMS },
  });
  session.on("error", () => undefined);
  session.on("stream", (stream, headers) => {
    stream.on("error", () => undefined);
    if (headers[":path"] === "/v1/agent.hello") {
      const result = { protocol: 1, version: "v1", instance: randomUUID() };
      respond(stream);
      stream.end(JSON.stringify({ result }));
      return;
    }
    if (headers[":path"] === "/v1/agent.describe") {
      respond(stream);
      stream.end(JSON.stringify({ result: { operations: {} } }));
      return;
    }
    attacks[attack]?.(stream);
  });
};

if (!isMainThread) {
  run(workerData as HostileAgentInput).catch((error: unknown) => {
    throw error;
  });
}
