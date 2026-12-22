import http2, { constants, type Http2Session } from "node:http2";
import type { TLSSocket } from "node:tls";
import {
  CONNECTION_WINDOW,
  LIVE_STREAM_WINDOW,
  MAX_SESSION_MEMORY,
  MAX_STREAMS,
  PING_EVERY_MS,
  PING_TIMEOUT_MS,
  STREAM_WINDOW,
} from "./limits";
import type { NewAgentProblem } from "./types";

/** What a connection is for, named by its ALPN value. */
export type Channel = "calls" | "streams" | "uploads";
export const ENROL_PROTOCOL = "rebroid-agent-enrol";
const CHANNELS: readonly Channel[] = ["calls", "streams", "uploads"];
export const channelProtocol = (channel: Channel) => `rebroid-agent-${channel}`;
export const AGENT_PROTOCOLS = [
  ENROL_PROTOCOL,
  ...CHANNELS.map(channelProtocol),
];
export const channelOf = (protocol: string | false | null): Channel | null =>
  CHANNELS.find((channel) => channelProtocol(channel) === protocol) ?? null;

/** Why the orchestrator ended a session, sent with its GOAWAY. */
export type Refusal =
  | "unknown-host"
  | "not-accepted"
  | "duplicate"
  | "incompatible"
  | "no-calls"
  | "misbehaved"
  | NewAgentProblem;

const TICK_MS = 1_000;
/** Pings go out every 10 s, so a live peer is never silent for this long. */
const SILENT_TICKS = (PING_EVERY_MS + PING_TIMEOUT_MS) / TICK_MS - 1;

const sessionOptions = (channel: Channel) => ({
  settings: {
    enablePush: false,
    initialWindowSize:
      channel === "streams" ? LIVE_STREAM_WINDOW : STREAM_WINDOW,
    maxConcurrentStreams: MAX_STREAMS,
  },
  maxSessionMemory: MAX_SESSION_MEMORY,
});

/**
 * Ends the session of a peer that went silent. Any byte counts as life, not
 * only a pong: on a slow link one may be queued behind much data. Ticks are
 * counted instead of time, so a process that was paused does not take its
 * peers for dead.
 */
const watchSilence = (session: Http2Session, socket: TLSSocket): void => {
  let heard = socket.bytesRead;
  let silentTicks = 0;
  let ticks = 0;
  const timer = setInterval(() => {
    if (socket.bytesRead !== heard) {
      heard = socket.bytesRead;
      silentTicks = 0;
    } else if (++silentTicks >= SILENT_TICKS) {
      session.destroy();
      return;
    }
    if (++ticks % (PING_EVERY_MS / TICK_MS) === 0 && !session.destroyed) {
      session.ping(() => undefined);
    }
  }, TICK_MS);
  timer.unref();
  session.once("close", () => clearInterval(timer));
};

const prepare = <Session extends Http2Session>(
  session: Session,
  socket: TLSSocket,
): Session => {
  socket.setNoDelay(true);
  // A failed session also emits `close`, which is what its owner acts on.
  session.on("error", () => undefined);
  watchSilence(session, socket);
  return session;
};

/** The orchestrator's end: it sends the requests. */
export const clientSession = (socket: TLSSocket, channel: Channel) => {
  const session = http2.connect("https://agent", {
    createConnection: () => socket,
    ...sessionOptions(channel),
  });
  session.once("connect", () => session.setLocalWindowSize(CONNECTION_WINDOW));
  return prepare(session, socket);
};

/** The agent's end: it answers them. */
export const serverSession = (socket: TLSSocket, channel: Channel) => {
  const session = http2.performServerHandshake(socket, sessionOptions(channel));
  session.setLocalWindowSize(CONNECTION_WINDOW);
  return prepare(session, socket);
};

/** Whether the peer sends anything within `timeoutMs`. */
export const answers = (
  session: Http2Session,
  socket: TLSSocket,
  timeoutMs: number,
): Promise<boolean> =>
  new Promise((resolve) => {
    if (session.destroyed) {
      resolve(false);
      return;
    }
    const before = socket.bytesRead;
    const settle = (alive: boolean) => {
      clearTimeout(timer);
      session.off("close", onClose);
      resolve(alive);
    };
    const onClose = () => settle(false);
    const timer = setTimeout(
      () => settle(socket.bytesRead !== before),
      timeoutMs,
    );
    session.once("close", onClose);
    session.ping((error) => {
      if (!error) settle(true);
    });
  });

const REFUSAL_GRACE_MS = 1_000;

/**
 * Ends a session with a reason the agent can read. The agent closes the
 * connection when it has it. `atOnce` drops the connection without waiting.
 */
export const refuse = (
  session: Http2Session,
  reason: Refusal,
  atOnce = false,
): void => {
  if (session.destroyed) return;
  session.goaway(constants.NGHTTP2_NO_ERROR, 0, Buffer.from(reason));
  if (atOnce) {
    session.destroy();
    return;
  }
  const timer = setTimeout(() => session.destroy(), REFUSAL_GRACE_MS);
  session.once("close", () => clearTimeout(timer));
};
