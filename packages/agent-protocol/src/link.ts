import { z } from "zod";
import { AgentConnection, HostTraffic } from "./agent-connection";
import { HostSession } from "./agent-session";
import { answers, type Refusal, refuse } from "./connection";
import {
  MAX_DESCRIPTION_BYTES,
  MAX_HELLO_BYTES,
  MAX_JOINS_PER_MINUTE,
  SUPPORTED_PROTOCOLS,
} from "./limits";
import { createLinkListener, type Newcomer } from "./link-listener";
import { MinuteLimit } from "./minute-limit";
import { networkOf } from "./network-of";
import { DESCRIBE, HELLO } from "./serve-operations";
import {
  type AgentDirectory,
  type AgentHello,
  type AgentLink,
  AgentLinkError,
  type AgentLinkObserver,
  type AgentLog,
  type AgentStatus,
  type NewAgentCheck,
  type NewAgentRefusal,
} from "./types";
import type { Authority } from "./x509";

/** An agent that was refused waits 30 s before its next attempt. */
const CONNECTING_MS = 35_000;
/** One whose host was not accepted waits up to 2 minutes. */
const TURNED_AWAY_CONNECTING_MS = 125_000;
const HELLO_TIMEOUT_MS = 10_000;
const DUPLICATE_CHECK_MS = 5_000;
const MISBEHAVED_MS = 60_000;
/** Undecided connections of one host. One more closes the oldest. */
const MAX_JOINING = 6;
/** Networks whose attempts are remembered per host. */
const MAX_NETWORKS = 1_000;

const helloSchema = z.object({
  protocol: z
    .number()
    .int()
    .min(SUPPORTED_PROTOCOLS.min)
    .max(SUPPORTED_PROTOCOLS.max),
  version: z.string().regex(/^[0-9A-Za-z.+-]{1,64}$/),
  instance: z.uuid(),
  services: z
    .array(z.string().regex(/^[a-z][a-z-]{0,31}$/))
    .max(16)
    .optional(),
});

/** What every agent says of itself, also one that is refused for the rest of its hello. */
const senderSchema = helloSchema
  .pick({ version: true })
  .extend({ protocol: z.number().int() });

const descriptionSchema = z.object({
  operations: z.record(
    z.string().regex(/^[A-Za-z][\w.-]{0,127}$/),
    z.number().int().min(1),
  ),
});

type Absence = Exclude<AgentStatus["status"], "connected">;

/** A host whose agent is let in. */
interface AcceptedHost {
  readonly id: string;
  readonly listener: (status: AgentStatus) => void;
  readonly checkNewAgent?: NewAgentCheck;
  readonly traffic: HostTraffic;
  /** How often each network has tried, so that a copied key cannot use up what the host's own agent needs. */
  readonly joins: Map<string, MinuteLimit>;
  /** Connections with an accepted key that are not decided yet. */
  readonly joining: Set<AgentConnection>;
  live: HostSession | null;
  /** What the listener heard last while no agent was connected. */
  absence: Absence | null;
  duplicate: { at: Date; address: string } | null;
  /** Rises when the host's record may have changed. A record read before no longer counts. */
  revision: number;
  /** Until then no agent of this host is let in, because it went over a limit. */
  blockedUntil: number;
  /** How long its agent may take to connect, from when it is accepted. */
  readonly connectingMs: number;
  connectingTimer?: NodeJS.Timeout;
}

/** Accepts the connections of agents and offers each host's as an `AgentSession`. */
export const createAgentLink = (options: {
  authority: Authority;
  directory: AgentDirectory;
  log: AgentLog;
  observer?: AgentLinkObserver;
  now?: () => number;
}): AgentLink => {
  const { directory, log, observer, now = Date.now } = options;
  const accepted = new Map<string, AcceptedHost>();
  /** The hosts whose agent was told that they are not accepted, until they are. */
  const turnedAway = new Set<string>();

  const isAccepted = (host: AcceptedHost) => accepted.get(host.id) === host;

  // ---- what listeners hear ----

  const reportAbsence = (host: AcceptedHost, status: Absence) => {
    if (!isAccepted(host) || host.live || host.absence === status) return;
    clearTimeout(host.connectingTimer);
    host.absence = status;
    if (status === "connecting") {
      host.connectingTimer = setTimeout(
        () => reportAbsence(host, "disconnected"),
        host.connectingMs,
      );
      host.connectingTimer.unref();
    }
    host.listener({ status });
  };

  const reportConnected = (host: AcceptedHost, session: HostSession) => {
    clearTimeout(host.connectingTimer);
    host.absence = null;
    host.listener({ status: "connected", session, duplicate: host.duplicate });
  };

  // ---- ending sessions ----

  const lose = (host: AcceptedHost, session: HostSession) => {
    if (host.live !== session) return;
    host.live = null;
    host.duplicate = null;
    log.info("A host's agent disconnected", {
      hostId: host.id,
      address: session.address,
    });
    reportAbsence(host, "disconnected");
  };

  const end = (host: AcceptedHost, reason: Refusal, atOnce = false) => {
    const session = host.live;
    if (!session) return;
    for (const connection of session.connections) {
      refuse(connection.session, reason, atOnce);
    }
    lose(host, session);
  };

  /** Ends a session whose key is not `keyHash`. A newcomer's is compared when it is decided. */
  const endOther = (host: AcceptedHost, keyHash: string | null) => {
    if (host.live && host.live.keyHash !== keyHash) end(host, "unknown-host");
  };

  /** Applies the host's record to its session and to what its listener hears. */
  const applyRecord = async (host: AcceptedHost): Promise<void> => {
    const revision = ++host.revision;
    const record = await directory.find(host.id);
    if (!isAccepted(host) || host.revision !== revision) return;
    endOther(host, record?.keyHash ?? null);
    if (!record?.keyHash) reportAbsence(host, "not-enrolled");
  };

  const applyRecordOf = (host: AcceptedHost) =>
    void applyRecord(host).catch((error: unknown) =>
      log.error("Could not read the agent of a host", {
        hostId: host.id,
        err: error,
      }),
    );

  // ---- letting agents in ----

  const helloOf = async (
    connection: AgentConnection,
    hostId: string,
  ): Promise<AgentHello | null> => {
    const { result } = await connection.call(HELLO, [], {
      deadlineMs: HELLO_TIMEOUT_MS,
      maxReplyBytes: MAX_HELLO_BYTES,
    });
    const hello = helloSchema.safeParse(result);
    if (hello.success) return hello.data;
    log.info("An agent does not work with this version of Rebroid", {
      hostId,
      supportedProtocol: SUPPORTED_PROTOCOLS.max,
      ...senderSchema.safeParse(result).data,
    });
    return null;
  };

  /**
   * What the agent can do, or null when it does not say so in a usable way:
   * then its answer to a call tells. Fails only when the connection did.
   */
  const operationsOf = async (
    connection: AgentConnection,
    hostId: string,
  ): Promise<ReadonlyMap<string, number> | null> => {
    try {
      const { result } = await connection.call(DESCRIBE, [], {
        deadlineMs: HELLO_TIMEOUT_MS,
        maxReplyBytes: MAX_DESCRIPTION_BYTES,
      });
      const { operations } = descriptionSchema.parse(result);
      return new Map(Object.entries(operations));
    } catch (error) {
      if (!connection.isOpen) throw error;
      const isOlder =
        error instanceof AgentLinkError && error.kind === "unsupported";
      if (!isOlder) {
        log.warn("An agent does not say what it can do", {
          hostId,
          err: error,
        });
      }
      return null;
    }
  };

  /**
   * Whether `newcomer` may take the host's place for its agent. Repeats when
   * the record or the live session changed while it was waiting for either.
   */
  const refusalOfAgent = async (
    host: AcceptedHost,
    newcomer: Newcomer,
    hello: AgentHello,
  ): Promise<Refusal | null> => {
    for (;;) {
      const { revision, live } = host;
      const record = await directory.find(host.id);
      if (!isAccepted(host)) return "not-accepted";
      if (record?.keyHash !== newcomer.keyHash) return "unknown-host";
      if (now() < host.blockedUntil) return "misbehaved";
      const isOtherAgent = live && live.instance !== hello.instance;
      if (
        isOtherAgent &&
        (await answers(
          live.calls.session,
          live.calls.socket,
          DUPLICATE_CHECK_MS,
        )) &&
        host.live === live
      ) {
        host.duplicate = { at: new Date(now()), address: newcomer.address };
        reportConnected(host, live);
        return "duplicate";
      }
      if (host.revision === revision && host.live === live) return null;
    }
  };

  const refuseNewAgent = <Reason extends NewAgentRefusal["reason"]>(
    host: AcceptedHost,
    { address }: Newcomer,
    reason: Reason,
  ): Reason => {
    observer?.newAgentRefused?.(host.id, {
      reason,
      at: new Date(now()),
      address,
    });
    return reason;
  };

  /**
   * Makes the key that used the host's open token its only one. What the host
   * had before is lost then, so the agent has to show first that it can serve
   * the host.
   */
  const takeOver = async (
    host: AcceptedHost,
    newcomer: Newcomer,
    session: HostSession,
  ): Promise<Refusal | null> => {
    const problem = (await host.checkNewAgent?.(session)) ?? null;
    if (!session.calls.isOpen) throw new AgentLinkError("lost");
    if (!isAccepted(host)) return "not-accepted";
    if (problem) return refuseNewAgent(host, newcomer, problem);
    if (!(await directory.promote(host.id, newcomer.keyHash))) {
      return "unknown-host";
    }
    host.revision += 1;
    host.blockedUntil = 0;
    log.info("A host has a new agent", {
      hostId: host.id,
      address: newcomer.address,
    });
    endOther(host, newcomer.keyHash);
    if (!session.calls.isOpen) reportAbsence(host, "disconnected");
    return null;
  };

  const connect = (host: AcceptedHost, session: HostSession) => {
    const previous = host.live;
    host.live = session;
    host.duplicate = null;
    for (const old of previous?.connections ?? []) old.session.destroy();
    session.calls.session.once("close", () => lose(host, session));
    log.info("A host's agent connected", {
      hostId: host.id,
      address: session.address,
      version: session.version,
    });
    reportConnected(host, session);
  };

  const joinsOf = (host: AcceptedHost, address: string): MinuteLimit => {
    const network = networkOf(address);
    let joins = host.joins.get(network);
    if (!joins) {
      if (host.joins.size >= MAX_NETWORKS) host.joins.clear();
      joins = new MinuteLimit(MAX_JOINS_PER_MINUTE, now);
      host.joins.set(network, joins);
    }
    return joins;
  };

  /** Lets a newcomer in, or returns why not. */
  const admit = async (
    newcomer: Newcomer,
    connection: AgentConnection,
  ): Promise<Refusal | null> => {
    const { hostId, keyHash, channel } = newcomer;
    const record = await directory.find(hostId);
    const isEnrolling =
      record?.keyHash !== keyHash && record?.enrolmentKeyHash === keyHash;
    if (record?.keyHash !== keyHash && !isEnrolling) return "unknown-host";
    const host = accepted.get(hostId);
    if (!host) return "not-accepted";
    if (isEnrolling && channel !== "calls") return "no-calls";
    const isBlocked = !isEnrolling && now() < host.blockedUntil;
    if (!joinsOf(host, newcomer.address).take(1) || isBlocked) {
      return "misbehaved";
    }
    newcomer.known();

    const [oldest] = host.joining;
    if (oldest && host.joining.size >= MAX_JOINING) {
      host.joining.delete(oldest);
      oldest.session.destroy();
    }
    host.joining.add(connection);
    try {
      const hello = await helloOf(connection, hostId);
      if (channel !== "calls") {
        const { live } = host;
        if (live?.keyHash !== keyHash || live.instance !== hello?.instance) {
          return "no-calls";
        }
        connection.letIn();
        live.attach(channel, connection);
        return null;
      }
      if (!hello) {
        reportAbsence(host, "incompatible");
        return isEnrolling
          ? refuseNewAgent(host, newcomer, "incompatible")
          : "incompatible";
      }
      const operations = await operationsOf(connection, hostId);
      const session = new HostSession(
        { ...newcomer, ...hello, operations },
        connection,
        (operation, outcome, seconds) =>
          observer?.call(hostId, operation, outcome, seconds),
      );
      const refusal =
        (isEnrolling && (await takeOver(host, newcomer, session))) ||
        (await refusalOfAgent(host, newcomer, hello));
      if (refusal || !connection.isOpen) return refusal;
      connection.letIn();
      connect(host, session);
      return null;
    } finally {
      host.joining.delete(connection);
    }
  };

  const receive = (newcomer: Newcomer) => {
    const { hostId, address, channel, socket } = newcomer;
    const connection: AgentConnection = new AgentConnection(
      socket,
      channel,
      accepted.get(hostId)?.traffic ?? new HostTraffic(),
      () => {
        log.warn("A host's agent went over a limit and was cut off", {
          hostId,
          address,
        });
        observer?.refused("misbehaved");
        const host = accepted.get(hostId);
        if (host?.live?.connections.includes(connection)) {
          host.blockedUntil = now() + MISBEHAVED_MS;
          end(host, "misbehaved", true);
        } else if (host) {
          joinsOf(host, address).exhaust();
        }
        refuse(connection.session, "misbehaved", true);
      },
    );
    admit(newcomer, connection).then(
      (refusal) => {
        if (!refusal) return;
        observer?.refused(refusal);
        if (refusal === "not-accepted" && !accepted.has(hostId)) {
          turnedAway.add(hostId);
        }
        const level = refusal === "duplicate" ? "warn" : "info";
        log[level]("Refused a host's agent", {
          hostId,
          address,
          channel,
          reason: refusal,
        });
        refuse(connection.session, refusal);
      },
      (error: unknown) => {
        log.info("Could not let a host's agent in", {
          hostId,
          address,
          err: error,
        });
        connection.session.destroy();
      },
    );
  };

  const listener = createLinkListener({ ...options, onNewcomer: receive });

  /** Lets a host's agent in no longer. Without a reason the agent tries again at once. */
  const release = (host: AcceptedHost, reason?: Refusal) => {
    if (!isAccepted(host)) return;
    accepted.delete(host.id);
    clearTimeout(host.connectingTimer);
    const { live } = host;
    for (const { session } of [...host.joining, ...(live?.connections ?? [])]) {
      if (reason) refuse(session, reason);
      else session.destroy();
    }
    if (!live) return;
    if (reason === "not-accepted") turnedAway.add(host.id);
    lose(host, live);
  };

  return {
    accept: (id, onStatus, checkNewAgent) => {
      if (accepted.has(id)) {
        throw new Error("The host's agent is already accepted.");
      }
      const host: AcceptedHost = {
        id,
        listener: onStatus,
        checkNewAgent,
        traffic: new HostTraffic(),
        joins: new Map(),
        joining: new Set(),
        live: null,
        absence: null,
        duplicate: null,
        revision: 0,
        blockedUntil: 0,
        connectingMs: turnedAway.delete(id)
          ? TURNED_AWAY_CONNECTING_MS
          : CONNECTING_MS,
      };
      accepted.set(id, host);
      reportAbsence(host, "connecting");
      applyRecordOf(host);
      return () => release(host, "not-accepted");
    },
    refresh: (hostId) => {
      const host = accepted.get(hostId);
      if (host) applyRecordOf(host);
    },
    receive: listener.receive,
    close: async () => {
      for (const host of accepted.values()) release(host);
      listener.close();
    },
  };
};
