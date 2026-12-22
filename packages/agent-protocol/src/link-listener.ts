import { constants, X509Certificate } from "node:crypto";
import type { AddressInfo, Socket } from "node:net";
import tls, { type TLSSocket } from "node:tls";
import { z } from "zod";
import { backoffMs, pause } from "./backoff";
import {
  AGENT_PROTOCOLS,
  type Channel,
  channelOf,
  ENROL_PROTOCOL,
} from "./connection";
import { readLine } from "./enrol";
import {
  checkAgentCertificate,
  keyHashOf,
  readAgentKey,
  sha256,
} from "./identity";
import { oldestOfLargestNetwork } from "./network-of";
import type { AgentDirectory, AgentLinkObserver, AgentLog } from "./types";
import {
  type Authority,
  issueAgentCertificate,
  issueServerCertificate,
} from "./x509";

const HANDSHAKE_TIMEOUT_MS = 10_000;
const ENROLMENT_LINE_TIMEOUT_MS = 5_000;
/** Connections that have not shown who they are. One more closes another. */
const MAX_ANONYMOUS = 256;

const enrolmentSchema = z.object({
  secret: z.string().length(43),
  publicKey: z.string(),
});

/** An agent whose certificate the authority signed. Its record is not checked yet. */
export interface Newcomer {
  hostId: string;
  keyHash: string;
  channel: Channel;
  socket: TLSSocket;
  /** Where it comes from. */
  address: string;
  /** Call once it was let in: it no longer counts as anonymous. */
  known(): void;
}

/** An IPv4 address of a dual-stack socket without its IPv6 prefix. */
const addressOf = (socket: Socket): string =>
  (socket.remoteAddress ?? "").replace(/^::ffff:/, "");

const endpointOf = (socket: Socket): string =>
  `${socket.remoteAddress} ${socket.remotePort}`;

/** Accepts TLS from agents, enrols new ones and hands over those with a certificate. */
export const createLinkListener = (options: {
  authority: Authority;
  directory: AgentDirectory;
  log: AgentLog;
  observer?: AgentLinkObserver;
  onNewcomer(newcomer: Newcomer): void;
}) => {
  const { authority, directory, log, observer } = options;
  const issuer = new X509Certificate(authority.certificate);
  const anonymous = new Map<string, Socket>();
  const closing = new AbortController();
  let server: tls.Server | undefined;

  const enrol = async (socket: TLSSocket): Promise<void> => {
    const address = addressOf(socket);
    const reply = (message: object) => {
      socket.write(`${JSON.stringify(message)}\n`);
      socket.destroySoon();
    };
    const refuse = (error: "invalid-token" | "unavailable") => {
      observer?.refused(error);
      reply({ error });
    };
    const line = await readLine(socket, ENROLMENT_LINE_TIMEOUT_MS);
    let request: { secret: string; publicKey: ReturnType<typeof readAgentKey> };
    try {
      const { secret, publicKey } = enrolmentSchema.parse(JSON.parse(line));
      request = { secret, publicKey: readAgentKey(publicKey) };
    } catch {
      log.info("Refused a malformed enrolment", { address });
      refuse("invalid-token");
      return;
    }
    try {
      const claimed = await directory.claimToken(
        sha256(request.secret),
        keyHashOf(request.publicKey),
      );
      if (!claimed) {
        log.warn("Refused an enrolment token", { address });
        refuse("invalid-token");
        return;
      }
      const { hostId } = claimed;
      const { publicKey } = request;
      const certificate = issueAgentCertificate(authority, {
        hostId,
        publicKey,
      });
      log.info("Issued a certificate to a host's agent", { hostId, address });
      reply({ certificate });
    } catch (error) {
      log.error("Could not enrol an agent", { address, err: error });
      refuse("unavailable");
    }
  };

  const onConnection = (socket: Socket) => {
    const endpoint = endpointOf(socket);
    anonymous.set(endpoint, socket);
    if (anonymous.size > MAX_ANONYMOUS) {
      const extra = oldestOfLargestNetwork(anonymous.values(), addressOf);
      if (extra) {
        anonymous.delete(endpointOf(extra));
        extra.destroy();
      }
    }
    socket.once("close", () => {
      if (anonymous.get(endpoint) === socket) anonymous.delete(endpoint);
    });
  };

  const onSecureConnection = (socket: TLSSocket) => {
    if (socket.destroyed) return;
    socket.on("error", () => undefined);
    const address = addressOf(socket);
    if (socket.alpnProtocol === ENROL_PROTOCOL) {
      enrol(socket).catch(() => socket.destroy());
      return;
    }
    const channel = channelOf(socket.alpnProtocol);
    const certificate = socket.getPeerX509Certificate();
    const agent = certificate && checkAgentCertificate(certificate, issuer);
    if (!channel || !agent) {
      observer?.refused("no-identity");
      log.debug("Dropped a connection without an agent's identity", {
        address,
      });
      socket.destroy();
      return;
    }
    const endpoint = endpointOf(socket);
    options.onNewcomer({
      ...agent,
      channel,
      socket,
      address,
      known: () => void anonymous.delete(endpoint),
    });
  };

  const listenOnce = (host: string, port: number): Promise<number> =>
    new Promise((resolve, reject) => {
      const own = issueServerCertificate(authority);
      const next = tls.createServer({
        key: own.privateKey,
        // The authority too: an enrolling agent compares it with its token.
        cert: own.certificate + authority.certificate,
        ca: authority.certificate,
        requestCert: true,
        // The certificate is checked in `checkAgentCertificate`.
        rejectUnauthorized: false,
        minVersion: "TLSv1.3",
        ALPNProtocols: AGENT_PROTOCOLS,
        handshakeTimeout: HANDSHAKE_TIMEOUT_MS,
        secureOptions: constants.SSL_OP_NO_TICKET,
      });
      next.on("connection", onConnection);
      next.on("secureConnection", onSecureConnection);
      next.on("tlsClientError", (error, socket) => {
        socket.destroy();
        log.debug("A TLS handshake failed", { reason: error.message });
      });
      next.once("error", reject);
      next.listen(port, host, () => {
        next.off("error", reject);
        next.on("error", (error) =>
          log.error("The agent listener failed", { err: error }),
        );
        server = next;
        resolve((next.address() as AddressInfo).port);
      });
    });

  return {
    /** Tries until it listens. `onFailure` is called for every failed attempt. */
    listen: async (
      { host, port }: { host: string; port: number },
      onFailure: () => void,
    ): Promise<{ port: number }> => {
      for (let failures = 1; ; failures += 1) {
        closing.signal.throwIfAborted();
        try {
          return { port: await listenOnce(host, port) };
        } catch (error) {
          onFailure();
          log.error("Could not listen for agents", { host, port, err: error });
          await pause(backoffMs(failures), closing.signal);
        }
      }
    },
    close: async (): Promise<void> => {
      closing.abort();
      for (const socket of anonymous.values()) socket.destroy();
      const open = server;
      if (open)
        await new Promise<void>((resolve) => open.close(() => resolve()));
    },
  };
};
