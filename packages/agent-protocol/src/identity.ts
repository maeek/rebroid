import {
  createHash,
  createPublicKey,
  type KeyObject,
  X509Certificate,
} from "node:crypto";

/** The name in the orchestrator's certificate, checked whatever address an agent dials. */
export const ORCHESTRATOR_NAME = "orchestrator.rebroid.internal";

const HOST_ID = /^[0-9A-Za-z._-]{1,64}$/;
const SUBJECT = /^URI:rebroid:host:([0-9A-Za-z._-]{1,64})$/;

export const sha256 = (value: string | Buffer): string =>
  createHash("sha256").update(value).digest("base64url");

/** Names a public key: base64url SHA-256 of its SPKI. */
export const keyHashOf = (publicKey: KeyObject): string =>
  sha256(publicKey.export({ type: "spki", format: "der" }));

export const subjectUriOf = (hostId: string): string => {
  if (!HOST_ID.test(hostId)) {
    throw new Error("A certificate cannot name this host id.");
  }
  return `rebroid:host:${hostId}`;
};

/** The host a certificate names. Null unless its only alternative name is one. */
const namedHost = (certificate: X509Certificate): string | null =>
  SUBJECT.exec(certificate.subjectAltName ?? "")?.[1] ?? null;

export const hostIdOf = (certificatePem: string): string => {
  const hostId = namedHost(new X509Certificate(certificatePem));
  if (!hostId) throw new Error("The certificate does not name a host.");
  return hostId;
};

/** `key` when an agent may use it: only EC keys on P-256. */
export const agentKeyOf = (key: KeyObject): KeyObject => {
  if (
    key.type !== "public" ||
    key.asymmetricKeyType !== "ec" ||
    key.asymmetricKeyDetails?.namedCurve !== "prime256v1"
  ) {
    throw new Error("An agent's key must be a public EC key on P-256.");
  }
  return key;
};

/** Reads the key an agent enrols with, base64 SPKI. */
export const readAgentKey = (spki: string): KeyObject =>
  agentKeyOf(
    createPublicKey({
      key: Buffer.from(spki, "base64"),
      format: "der",
      type: "spki",
    }),
  );

/**
 * Who a peer is: the only place a host id comes from. Null for a certificate
 * `authority` did not sign or that does not name exactly one host. Dates are
 * not checked: the host's record decides, and a wrong clock must not lock a
 * host out.
 */
export const checkAgentCertificate = (
  peer: X509Certificate,
  authority: X509Certificate,
): { hostId: string; keyHash: string } | null => {
  if (!peer.verify(authority.publicKey) || !peer.checkIssued(authority)) {
    return null;
  }
  const hostId = namedHost(peer);
  return hostId ? { hostId, keyHash: keyHashOf(peer.publicKey) } : null;
};
