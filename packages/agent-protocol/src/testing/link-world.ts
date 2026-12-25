import { generateKeyPairSync, randomUUID } from "node:crypto";
import { once } from "node:events";
import http2, { type ServerHttp2Session } from "node:http2";
import net, { type AddressInfo, type Socket } from "node:net";
import type { Duplex, Readable } from "node:stream";
import { setTimeout as delay } from "node:timers/promises";
import tls, { type TLSSocket } from "node:tls";
import { z } from "zod";
import { type Channel, channelProtocol } from "../connection";
import { enrolAgent } from "../enrol";
import { createEnrolmentToken } from "../enrolment-token";
import { keyHashOf, ORCHESTRATOR_NAME } from "../identity";
import { createAgentLink } from "../link";
import { runAgent } from "../run-agent";
import { serveLink } from "./serve-link";
import { openTunnel } from "./tunnel";
import type {
  AgentDirectory,
  AgentIdentity,
  AgentLog,
  AgentService,
  AgentSession,
  AgentStatus,
  NewAgentCheck,
  ServedOperation,
} from "../types";
import {
  type Authority,
  createAuthority,
  issueAgentCertificate,
  loadAuthority,
} from "../x509";

const HOUR_MS = 3_600_000;
const CLAIM_MS = 600_000;

export const until = async (
  what: string,
  holds: () => boolean,
  timeoutMs = 10_000,
): Promise<void> => {
  const deadline = performance.now() + timeoutMs;
  while (!holds()) {
    if (performance.now() > deadline)
      throw new Error(`Never happened: ${what}`);
    await delay(5);
  }
};

interface HostRecord {
  keyHash: string | null;
  token: { hash: string; expiresAt: number; keyHash: string | null } | null;
}

/** The rules of `host_agents`, in memory. */
class MemoryDirectory implements AgentDirectory {
  readonly hosts = new Map<string, HostRecord>();
  nowMs = Date.now();

  find(hostId: string) {
    const record = this.hosts.get(hostId);
    if (!record) return Promise.resolve(null);
    const { keyHash, token } = record;
    const isOpen = token && this.nowMs < token.expiresAt + CLAIM_MS;
    return Promise.resolve({
      keyHash,
      enrolmentKeyHash: isOpen ? token.keyHash : null,
    });
  }

  claimToken(secretHash: string, keyHash: string) {
    for (const [hostId, { token }] of this.hosts) {
      if (token?.hash !== secretHash || this.nowMs >= token.expiresAt) continue;
      if (token.keyHash && token.keyHash !== keyHash) continue;
      token.keyHash = keyHash;
      return Promise.resolve({ hostId });
    }
    return Promise.resolve(null);
  }

  promote(hostId: string, keyHash: string) {
    const record = this.hosts.get(hostId);
    if (record?.token?.keyHash !== keyHash) return Promise.resolve(false);
    record.keyHash = keyHash;
    record.token = null;
    return Promise.resolve(true);
  }

  openToken(hostId: string, secretHash: string): void {
    const record = this.hosts.get(hostId) ?? { keyHash: null, token: null };
    record.token = {
      hash: secretHash,
      expiresAt: this.nowMs + HOUR_MS,
      keyHash: null,
    };
    this.hosts.set(hostId, record);
  }
}

/** Collects every log line as the text a log file would have. */
const memoryLog = () => {
  const lines: string[] = [];
  const write =
    (level: string) => (message: string, fields?: Record<string, unknown>) => {
      const { err, ...rest } = fields ?? {};
      const error = err instanceof Error ? `${err.message} ${err.stack}` : err;
      lines.push(JSON.stringify({ level, message, ...rest, err: error }));
    };
  const log: AgentLog = {
    debug: write("debug"),
    info: write("info"),
    warn: write("warn"),
    error: write("error"),
  };
  return { log, lines, has: (text: string) => lines.join("\n").includes(text) };
};

/**
 * One TCP hop with a delay each way, which can stop passing anything on.
 * `inOnePiece` passes on what arrived during a delay together, as a busy
 * process reads it.
 */
export const slowHop = async (
  target: number,
  delayMs: number,
  { inOnePiece = false } = {},
) => {
  const sockets = new Set<Socket>();
  let frozen = false;
  const forward = (from: Socket, to: Socket) => {
    const held: Buffer[] = [];
    from.on("data", (chunk: Buffer) => {
      if (inOnePiece) {
        if (held.push(chunk) > 1) return;
        setTimeout(() => {
          const piece = Buffer.concat(held.splice(0));
          if (!frozen && !to.destroyed) to.write(piece);
        }, delayMs);
        return;
      }
      if (delayMs === 0) {
        if (!frozen) to.write(chunk);
        return;
      }
      setTimeout(() => {
        if (!frozen && !to.destroyed) to.write(chunk);
      }, delayMs);
    });
    from.on("error", () => undefined);
    from.on("close", () => {
      if (!frozen) setTimeout(() => to.destroy(), delayMs);
    });
  };
  const server = net.createServer((near) => {
    const far = net.connect(target, "127.0.0.1");
    for (const socket of [near, far]) {
      sockets.add(socket);
      socket.setNoDelay(true);
    }
    forward(near, far);
    forward(far, near);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  return {
    port,
    address: `http://127.0.0.1:${port}`,
    freeze: () => {
      frozen = true;
    },
    cut: () => {
      for (const socket of sockets) socket.destroy();
      sockets.clear();
    },
    close: () => {
      for (const socket of sockets) socket.destroy();
      server.close();
    },
  };
};

const anyInput = z.array(z.unknown());

export const read = (
  run: (args: unknown[], signal: AbortSignal) => unknown,
): ServedOperation => ({
  kind: "read",
  input: anyInput,
  run: async (args, signal) => run(args, signal),
});
export const change = (
  run: (args: unknown[], signal: AbortSignal) => unknown,
): ServedOperation => ({ ...read(run), kind: "change" }) as ServedOperation;
export const duplex = (
  open: (args: unknown[], signal: AbortSignal) => Duplex,
): ServedOperation => ({
  kind: "duplex",
  input: anyInput,
  open: async (args, signal) => open(args, signal),
});
export const upload = (
  receive: (args: unknown[], body: Readable) => Promise<unknown>,
): ServedOperation => ({ kind: "upload", input: anyInput, receive });

/** Its errors carry its name as their type. */
export const serviceOf = (
  operations: Record<string, ServedOperation>,
  name = "test",
): AgentService => ({
  name,
  operations,
  encodeError: (error) => ({
    type: name,
    message: error instanceof Error ? error.message : "unknown",
    reason: null,
  }),
});

/** What a host's listener heard. */
class HostWatch {
  readonly heard: AgentStatus[] = [];

  readonly listener = (status: AgentStatus) => void this.heard.push(status);

  get last(): AgentStatus["status"] | undefined {
    return this.heard.at(-1)?.status;
  }

  get session(): AgentSession | null {
    const last = this.heard.at(-1);
    return last?.status === "connected" ? last.session : null;
  }

  async connected(): Promise<AgentSession> {
    await until("the agent connected", () => this.session !== null);
    if (!this.session) throw new Error("The agent left again.");
    return this.session;
  }
}

export interface RawAgent {
  socket: TLSSocket;
  session: ServerHttp2Session;
  /** The reason of the GOAWAY, or `closed` without one. */
  refusal: Promise<string>;
}

/** A listening link with its directory, and agents for its hosts. */
export const startLinkWorld = async () => {
  const made = createAuthority(new Date());
  const authority: Authority = loadAuthority(
    made.certificate,
    made.privateKeyPem,
  );
  const directory = new MemoryDirectory();
  const linkLog = memoryLog();
  const agentLog = memoryLog();
  const refused: string[] = [];
  const newAgentsRefused: { hostId: string; reason: string }[] = [];
  const calls: { hostId: string; operation: string; outcome: string }[] = [];
  const cleanups: (() => unknown)[] = [];
  let nowMs: number | null = null;
  const link = createAgentLink({
    authority,
    directory,
    log: linkLog.log,
    observer: {
      call: (hostId, operation, outcome) =>
        void calls.push({ hostId, operation, outcome }),
      refused: (reason) => void refused.push(reason),
      newAgentRefused: (hostId, { reason }) =>
        void newAgentsRefused.push({ hostId, reason }),
    },
    now: () => nowMs ?? Date.now(),
  });
  const served = await serveLink(link);
  const { port, address } = served;

  const token = (hostId: string, at = address) => {
    const created = createEnrolmentToken({
      address: at,
      fingerprint: authority.fingerprint,
    });
    directory.openToken(hostId, created.secretHash);
    return created.token;
  };

  const enrol = (hostId: string, at?: string): Promise<AgentIdentity> =>
    enrolAgent(token(hostId, at), new AbortController().signal);

  /** An identity whose record is already stored. */
  const identity = (hostId = randomUUID(), at = address) => {
    const { publicKey, privateKey } = generateKeyPairSync("ec", {
      namedCurve: "prime256v1",
    });
    directory.hosts.set(hostId, { keyHash: keyHashOf(publicKey), token: null });
    return {
      hostId,
      identity: {
        certificate: issueAgentCertificate(authority, { hostId, publicKey }),
        ca: authority.certificate,
        privateKey: privateKey
          .export({ type: "pkcs8", format: "pem" })
          .toString(),
        address: at,
        tokenHash: "",
      } satisfies AgentIdentity,
    };
  };

  const accept = (hostId: string, checkNewAgent?: NewAgentCheck) => {
    const watch = new HostWatch();
    const release = link.accept(hostId, watch.listener, checkNewAgent);
    return { watch, release };
  };

  const agentWith = (
    of: AgentIdentity,
    services: AgentService[],
    version = "v1.2.3",
  ) => {
    const running = runAgent({
      identity: of,
      version,
      services,
      log: agentLog.log,
    });
    cleanups.push(() => running.stop(0));
    return running;
  };

  const agent = (
    of: AgentIdentity,
    operations: Record<string, ServedOperation> = {},
    version?: string,
  ) => agentWith(of, [serviceOf(operations)], version);

  /** A host whose agent is connected and serves `operations`. */
  const connectedHost = async (
    operations: Record<string, ServedOperation> = {},
    at?: string,
  ) => {
    const made = identity(undefined, at);
    const { watch, release } = accept(made.hostId);
    const running = agent(made.identity, operations);
    return {
      ...made,
      watch,
      release,
      running,
      session: await watch.connected(),
    };
  };

  /** An agent's TLS connection with nothing on it. */
  const rawSocket = async (
    of: Pick<AgentIdentity, "certificate" | "privateKey"> | null,
    protocols: string[] = [channelProtocol("calls")],
    at = port,
  ): Promise<TLSSocket> => {
    const socket = tls.connect({
      socket: await openTunnel(at),
      ca: authority.certificate,
      servername: ORCHESTRATOR_NAME,
      ALPNProtocols: protocols,
      ...(of ? { cert: of.certificate, key: of.privateKey } : {}),
    });
    cleanups.push(() => socket.destroy());
    socket.on("error", () => undefined);
    await once(socket, "secureConnect");
    return socket;
  };

  /** An agent's end of one connection without `runAgent`. */
  const rawAgent = async (
    of: Pick<AgentIdentity, "certificate" | "privateKey"> | null,
    channel: Channel = "calls",
    protocols?: string[],
    at?: number,
  ): Promise<RawAgent> => {
    const socket = await rawSocket(
      of,
      protocols ?? [channelProtocol(channel)],
      at,
    );
    const session = http2.performServerHandshake(socket);
    session.on("error", () => undefined);
    const refusal = new Promise<string>((resolve) => {
      session.on("goaway", (_code: number, _last: number, data?: Buffer) => {
        if (data?.length) resolve(data.toString());
      });
      session.once("close", () => resolve("closed"));
    });
    return { socket, session, refusal };
  };

  return {
    authority,
    directory,
    link,
    served,
    port,
    address,
    refused,
    newAgentsRefused,
    calls,
    linkLog,
    agentLog,
    token,
    enrol,
    identity,
    accept,
    agent,
    agentWith,
    connectedHost,
    rawSocket,
    rawAgent,
    now: () => nowMs ?? Date.now(),
    setNow: (value: number) => {
      nowMs = value;
    },
    after: (cleanup: () => unknown) => void cleanups.push(cleanup),
    close: async () => {
      await Promise.all(cleanups.map((cleanup) => cleanup()));
      await link.close();
      await served.close();
    },
  };
};
export type LinkWorld = Awaited<ReturnType<typeof startLinkWorld>>;

/** Answers `agent.hello` on a raw agent's session. */
export const answerHello = (
  { session }: RawAgent,
  hello: object = { protocol: 1, version: "v1", instance: randomUUID() },
): void => {
  session.on("stream", (stream, headers) => {
    stream.on("error", () => undefined);
    if (headers[":path"] !== "/v1/agent.hello") return;
    stream.respond({ ":status": 200, "rebroid-now": String(Date.now()) });
    stream.end(JSON.stringify({ result: hello }));
  });
};
