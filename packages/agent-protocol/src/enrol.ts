import { createPublicKey, generateKeyPairSync } from "node:crypto";
import type { DetailedPeerCertificate, TLSSocket } from "node:tls";
import { z } from "zod";
import { ENROL_PROTOCOL } from "./connection";
import { dial } from "./dial";
import { readEnrolmentToken } from "./enrolment-token";
import { sha256 } from "./identity";
import { MAX_ENROLMENT_LINE_BYTES } from "./limits";
import type { AgentIdentity } from "./types";
import { certificatePemOf } from "./x509";

const REPLY_TIMEOUT_MS = 10_000;

/** Why the orchestrator, or the agent itself, did not complete an enrolment. */
export class EnrolmentError extends Error {
  override name = "EnrolmentError";

  constructor(
    readonly kind:
      "malformed-token" | "wrong-authority" | "invalid-token" | "unavailable",
  ) {
    super(
      {
        "malformed-token": "The enrolment token is not complete.",
        "wrong-authority":
          "The address leads to a server that is not the one that made the enrolment token.",
        "invalid-token":
          "The enrolment token was used, has expired or was replaced. A new enrolment command is needed.",
        unavailable: "Rebroid could not enrol this host.",
      }[kind],
    );
  }
}

const replySchema = z.union([
  z.object({ certificate: z.string().max(MAX_ENROLMENT_LINE_BYTES) }),
  z.object({ error: z.enum(["invalid-token", "unavailable"]) }),
]);

/** The one line the other end sends. Rejects when it is too long, late or cut off. */
export const readLine = (
  socket: TLSSocket,
  timeoutMs: number,
): Promise<string> =>
  new Promise((resolve, reject) => {
    let text = "";
    const settle = (line: string | null) => {
      clearTimeout(timer);
      socket.off("data", onData);
      if (line === null) reject(new Error("No complete line arrived."));
      else resolve(line);
    };
    const onData = (chunk: Buffer) => {
      text += chunk.toString("latin1");
      const end = text.indexOf("\n");
      const length = end < 0 ? text.length : end;
      if (length > MAX_ENROLMENT_LINE_BYTES) settle(null);
      else if (end >= 0) settle(text.slice(0, end));
    };
    const timer = setTimeout(() => settle(null), timeoutMs);
    socket.on("data", onData);
    socket.once("close", () => settle(null));
  });

/** The self-signed certificate at the end of the server's chain. */
const authorityOf = (socket: TLSSocket): Buffer => {
  let certificate: DetailedPeerCertificate = socket.getPeerCertificate(true);
  while (
    certificate.issuerCertificate &&
    certificate.issuerCertificate !== certificate
  ) {
    certificate = certificate.issuerCertificate;
  }
  return certificate.raw;
};

/** A new private key for an agent, PEM. It never leaves the agent. */
export const createAgentKey = (): string =>
  generateKeyPairSync("ec", { namedCurve: "prime256v1" })
    .privateKey.export({ type: "pkcs8", format: "pem" })
    .toString();

/**
 * Trades a token for an identity. The token is bound to the first key that
 * uses it, so a caller that tries again passes the same `privateKey`: the
 * reply to an earlier attempt may have been lost.
 */
export const enrolAgent = async (
  token: string,
  signal: AbortSignal,
  privateKey = createAgentKey(),
): Promise<AgentIdentity> => {
  const content = readEnrolmentToken(token);
  if (!content) throw new EnrolmentError("malformed-token");
  const { address, fingerprint, secret } = content;

  // The first connection only fetches the authority. Nothing is sent until a
  // second one is verified against it.
  const probe = await dial(
    address,
    { protocol: ENROL_PROTOCOL, rejectUnauthorized: false },
    signal,
  );
  const authority = authorityOf(probe);
  probe.destroy();
  if (sha256(authority) !== fingerprint) {
    throw new EnrolmentError("wrong-authority");
  }
  const ca = certificatePemOf(authority);

  const socket = await dial(address, { protocol: ENROL_PROTOCOL, ca }, signal);
  const cancel = () => socket.destroy();
  signal.addEventListener("abort", cancel, { once: true });
  try {
    const publicKey = createPublicKey(privateKey)
      .export({ type: "spki", format: "der" })
      .toString("base64");
    socket.write(`${JSON.stringify({ secret, publicKey })}\n`);
    const reply = replySchema.parse(
      JSON.parse(await readLine(socket, REPLY_TIMEOUT_MS)),
    );
    if ("error" in reply) throw new EnrolmentError(reply.error);
    return {
      certificate: reply.certificate,
      ca,
      privateKey,
      address,
      tokenHash: sha256(token),
    };
  } finally {
    signal.removeEventListener("abort", cancel);
    socket.destroy();
  }
};
