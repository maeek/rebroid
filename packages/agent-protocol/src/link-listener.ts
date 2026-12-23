import { constants, X509Certificate } from "node:crypto";
import type { Duplex } from "node:stream";
import tls, { type TLSSocket } from "node:tls";
import type { WebSocket } from "ws";
import { z } from "zod";
import { carrierOf, closeTogether } from "./carrier";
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

interface Connection {
  readonly address: string;
  readonly stream: Duplex;
}

/**
 * Accepts the TLS of agents inside their WebSockets, enrols new ones and hands
 * over those with a certificate.
 */
export const createLinkListener = (options: {
  authority: Authority;
  directory: AgentDirectory;
  log: AgentLog;
  observer?: AgentLinkObserver;
  onNewcomer(newcomer: Newcomer): void;
}) => {
  const { authority, directory, log, observer } = options;
  const issuer = new X509Certificate(authority.certificate);
  const own = issueServerCertificate(authority);
  const connections = new Set<Connection>();
  const anonymous = new Set<Connection>();
  let isClosed = false;

  const enrol = async (socket: TLSSocket, address: string): Promise<void> => {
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

  const onSecureConnection = (socket: TLSSocket, connection: Connection) => {
    if (socket.destroyed) return;
    socket.on("error", () => undefined);
    closeTogether(socket, connection.stream);
    const { address } = connection;
    if (socket.alpnProtocol === ENROL_PROTOCOL) {
      enrol(socket, address).catch(() => socket.destroy());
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
    options.onNewcomer({
      ...agent,
      channel,
      socket,
      address,
      known: () => void anonymous.delete(connection),
    });
  };

  /** A server for one connection, which tells whose the TLS socket is. It never listens. */
  const serverFor = (connection: Connection): tls.Server => {
    const server = tls.createServer({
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
    server.on("secureConnection", (socket) =>
      onSecureConnection(socket, connection),
    );
    server.on("tlsClientError", (error, socket) => {
      socket.destroy();
      connection.stream.destroy();
      log.debug("A TLS handshake failed", { reason: error.message });
    });
    return server;
  };

  return {
    receive: (webSocket: WebSocket, address: string): void => {
      if (isClosed) {
        webSocket.terminate();
        return;
      }
      const stream = carrierOf(webSocket);
      const connection = { address, stream };
      connections.add(connection);
      anonymous.add(connection);
      stream.once("close", () => {
        connections.delete(connection);
        anonymous.delete(connection);
      });
      if (anonymous.size > MAX_ANONYMOUS) {
        const extra = oldestOfLargestNetwork(anonymous, (each) => each.address);
        if (extra) {
          anonymous.delete(extra);
          extra.stream.destroy();
        }
      }
      serverFor(connection).emit("connection", stream);
    },
    close: (): void => {
      isClosed = true;
      for (const { stream } of connections) stream.destroy();
    },
  };
};
