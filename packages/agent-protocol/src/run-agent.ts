import { randomUUID } from "node:crypto";
import { constants, type Http2Session } from "node:http2";
import { backoffMs, pause } from "./backoff";
import { type Channel, channelProtocol, serverSession } from "./connection";
import { connectionProblem, dial } from "./dial";
import { PROTOCOL_VERSION } from "./limits";
import { mergeServices } from "./merge-services";
import { type AgentWork, serveOperations } from "./serve-operations";
import type {
  AgentHello,
  AgentIdentity,
  AgentLog,
  AgentService,
} from "./types";

const REFUSED_DELAY_MS = 30_000;
const REFUSED_DELAYS_MS: Readonly<Record<string, number>> = {
  "no-calls": 1_000,
  misbehaved: 60_000,
};
/**
 * Rebroid turns away an agent whose host it does not use, which may last for
 * months: the host or all agents are turned off. So the wait doubles up to
 * this, and `link.ts` waits longer than this for an agent it turned away.
 */
const MAX_NOT_ACCEPTED_DELAY_MS = 2 * 60_000;
/** Short, so that hosts are back within seconds of the orchestrator's restart. */
const MAX_RECONNECT_MS = 5_000;
/** A session this long shows that the link works, so the next loss starts from 1 s. */
const STEADY_MS = 60_000;
const CLOSE_TIMEOUT_MS = 1_000;

/** How long to wait after the same refusal came `times` times in a row. */
const refusedDelayMs = (reason: string, times: number): number => {
  const ms = REFUSED_DELAYS_MS[reason] ?? REFUSED_DELAY_MS;
  if (reason !== "not-accepted") return ms;
  const longestMs = Math.min(ms * 2 ** (times - 1), MAX_NOT_ACCEPTED_DELAY_MS);
  // Agents that were turned away together do not come back together.
  return longestMs * (1 - Math.random() / 4);
};

const closed = (session: Http2Session): Promise<void> =>
  new Promise((resolve) => {
    if (session.destroyed) resolve();
    else session.once("close", () => resolve());
  });

/** Resolves when `work` is done or `ms` have passed. */
const within = async (ms: number, work: Promise<unknown>): Promise<void> => {
  const done = new AbortController();
  await Promise.race([work, pause(ms, done.signal)]);
  done.abort();
};

/**
 * Keeps this host connected to the orchestrator and serves `services` to it.
 * Every connection is made by the agent and answered by it: the orchestrator
 * sends the requests.
 */
export const runAgent = (options: {
  identity: AgentIdentity;
  version: string;
  services: readonly AgentService[];
  log: AgentLog;
}): { stop(graceMs: number): Promise<void> } => {
  const { identity, log } = options;
  const services = mergeServices(options.services);
  const hello: AgentHello = {
    protocol: PROTOCOL_VERSION,
    version: options.version,
    instance: randomUUID(),
    services: services.names,
  };
  const stopping = new AbortController();
  const ended = new AbortController();
  const work: AgentWork = { stopping: stopping.signal, running: new Set() };
  const sessions = new Set<Http2Session>();

  /** One connection from start to end. Returns why the orchestrator refused it, if it did. */
  const connectOnce = async (
    channel: Channel,
    signals: { stop: AbortSignal; drop: AbortSignal },
    onHello: (session: Http2Session) => void,
  ): Promise<string | null> => {
    const socket = await dial(
      identity.address,
      {
        protocol: channelProtocol(channel),
        ca: identity.ca,
        cert: identity.certificate,
        key: identity.privateKey,
      },
      signals.stop,
    );
    const session = serverSession(socket, channel);
    let refusal: string | null = null;
    session.on("goaway", (code: number, _last: number, data?: Buffer) => {
      const reason = data?.toString("latin1") ?? "";
      if (
        code === constants.NGHTTP2_NO_ERROR &&
        /^[a-z-]{1,32}$/.test(reason)
      ) {
        refusal = reason;
      }
    });
    const drop = () => session.destroy();
    signals.drop.addEventListener("abort", drop, { once: true });
    sessions.add(session);
    serveOperations(session, {
      services,
      hello,
      onHello: () => onHello(session),
      work,
      log,
    });
    await closed(session);
    sessions.delete(session);
    signals.drop.removeEventListener("abort", drop);
    return refusal;
  };

  /** Connects again and again until `lost` or a stop. Only `lost` and the end of a stop drop a session. */
  const stayConnected = async (
    channel: Channel,
    lost: AbortSignal | null,
    onHello: (session: Http2Session) => void = () => undefined,
  ): Promise<void> => {
    const drop = AbortSignal.any(lost ? [ended.signal, lost] : [ended.signal]);
    const stop = AbortSignal.any([drop, stopping.signal]);
    let failures = 0;
    /** What stopped the last attempt. The same again is not worth another warning. */
    let problem: string | null = null;
    let refusals = 0;
    while (!stop.aborted) {
      const startedAt = performance.now();
      let refusedMs: number | null = null;
      try {
        const refusal = await connectOnce(channel, { stop, drop }, onHello);
        if (refusal !== null) {
          const isNews = channel === "calls" && refusal !== problem;
          log[isNews ? "warn" : "debug"]("Rebroid refused the connection", {
            channel,
            reason: refusal,
          });
          refusals = refusal === problem ? refusals + 1 : 1;
          refusedMs = refusedDelayMs(refusal, refusals);
        } else if (channel === "calls" && !stop.aborted) {
          log.warn("The connection to Rebroid was lost");
        }
        problem = refusal;
      } catch (error) {
        if (!stop.aborted) {
          const reason = connectionProblem(error);
          log[reason === problem ? "debug" : "warn"](
            "Could not connect to Rebroid",
            { channel, address: identity.address, reason },
          );
          problem = reason;
        }
      }
      if (performance.now() - startedAt >= STEADY_MS) failures = 0;
      failures += 1;
      const longestMs = Math.min(backoffMs(failures), MAX_RECONNECT_MS);
      await pause(refusedMs ?? Math.random() * longestMs, stop);
    }
  };

  const connected = stayConnected("calls", null, (session) => {
    log.info("Connected to Rebroid", { address: identity.address });
    // The orchestrator lets the others in only while this session lasts.
    const lost = new AbortController();
    session.once("close", () => lost.abort());
    for (const channel of ["streams", "uploads"] as const) {
      stayConnected(channel, lost.signal).catch((error: unknown) =>
        log.error("A connection to Rebroid was given up", {
          channel,
          err: error,
        }),
      );
    }
  });

  return {
    stop: async (graceMs) => {
      stopping.abort();
      await within(graceMs, Promise.allSettled(work.running));
      const open = [...sessions];
      for (const session of open) session.close();
      await within(CLOSE_TIMEOUT_MS, Promise.all(open.map(closed)));
      ended.abort();
      await connected;
    },
  };
};
