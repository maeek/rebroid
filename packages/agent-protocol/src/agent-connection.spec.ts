import { once } from "node:events";
import http2, {
  type ServerHttp2Session,
  type ServerHttp2Stream,
} from "node:http2";
import net, { type AddressInfo } from "node:net";
import type { TLSSocket } from "node:tls";
import { expect, it, onTestFinished, vi } from "vitest";
import { AgentConnection } from "./agent-connection";
import {
  MAX_JOINING_BYTES,
  MAX_LINE_BYTES,
  MAX_MESSAGE_BYTES,
  MAX_UNREAD_BYTES,
} from "./limits";
import { MinuteLimit } from "./minute-limit";
import { until } from "./testing/link-world";

const MAX_OVERHEAD = 200_000;

/** A connection to an agent in this process, which `answer` makes send whatever it likes. */
const connect = async (answer?: (stream: ServerHttp2Stream) => void) => {
  const server = net.createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const arrived = once(server, "connection");
  const { port } = server.address() as AddressInfo;
  const near = net.connect(port, "127.0.0.1");
  const [far] = (await arrived) as [net.Socket];
  const agent = http2.performServerHandshake(far, {
    // Node's default holds back what a test sends at once.
    maxSessionMemory: 128,
  });
  agent.on("error", () => undefined);
  agent.on("stream", (stream) => {
    stream.on("error", () => undefined);
    stream.respond({ ":status": 200, "rebroid-now": String(Date.now()) });
    answer?.(stream);
  });
  const misbehaved = vi.fn(() => connection.session.destroy());
  const connection = new AgentConnection(
    near as TLSSocket,
    "calls",
    {
      feed: new MinuteLimit(Infinity),
      overhead: new MinuteLimit(MAX_OVERHEAD),
    },
    misbehaved,
  );
  await once(connection.session, "connect");
  onTestFinished(() => {
    connection.session.destroy();
    server.close();
  });
  return { agent, connection, misbehaved };
};

/** Sends more than `bytes` in frames that belong to no reply, and then leaves. */
const sendForNothing = async (
  agent: ServerHttp2Session,
  { session }: AgentConnection,
  bytes: number,
) => {
  const closed = once(session, "close");
  const padding = "x".repeat(16_000);
  for (let sent = 0; sent <= bytes; sent += padding.length) {
    agent.altsvc(padding, "https://agent");
  }
  agent.close();
  await closed;
};

it("lets an agent send little for nothing before it is let in", async () => {
  const { agent, connection, misbehaved } = await connect();
  await sendForNothing(agent, connection, MAX_JOINING_BYTES);
  expect(misbehaved).toHaveBeenCalledOnce();
});

it("counts for the host what its agent sends for nothing", async () => {
  const { agent, connection, misbehaved } = await connect();
  connection.letIn();
  await sendForNothing(agent, connection, MAX_JOINING_BYTES);
  expect(misbehaved).not.toHaveBeenCalled();

  const next = await connect();
  next.connection.letIn();
  await sendForNothing(next.agent, next.connection, MAX_OVERHEAD);
  expect(next.misbehaved).toHaveBeenCalledOnce();
});

it("cuts an agent off for too many replies it does not finish", async () => {
  const size = MAX_MESSAGE_BYTES - 1;
  const { connection, misbehaved } = await connect((stream) => {
    stream.write(Buffer.alloc(size));
  });
  const calls = Array.from(
    { length: Math.floor(MAX_UNREAD_BYTES / size) + 1 },
    () => connection.call("test.any", [], { deadlineMs: 4_000 }),
  );
  await Promise.allSettled(calls);
  expect(misbehaved).toHaveBeenCalledOnce();
});

it("cuts an agent off for a line of a feed that never ends", async () => {
  const { connection, misbehaved } = await connect((stream) => {
    stream.write(Buffer.alloc(MAX_LINE_BYTES + 1));
  });
  connection.watch("test.feed", {
    frame: () => undefined,
    closed: () => undefined,
  });
  await until("it was cut off", () => misbehaved.mock.calls.length > 0, 2_000);
});
