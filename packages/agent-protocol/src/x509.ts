import {
  createPrivateKey,
  generateKeyPairSync,
  type KeyObject,
  randomBytes,
  sign,
  X509Certificate,
} from "node:crypto";
import {
  agentKeyOf,
  keyHashOf,
  ORCHESTRATOR_NAME,
  sha256,
  subjectUriOf,
} from "./identity";

/**
 * Writes the three certificates of an agent connection. It only encodes:
 * everything that reads a certificate or a key uses `node:crypto`. A library
 * would add about ten packages to the process that holds the engine socket.
 */

export interface Authority {
  /** PEM. */
  certificate: string;
  privateKey: KeyObject;
  /** base64url SHA-256 of the certificate's DER. */
  fingerprint: string;
}

const DAY_MS = 86_400_000;
const AUTHORITY_YEARS = 20;

// ---- DER ----

const tlv = (tag: number, ...parts: Buffer[]): Buffer => {
  const content = Buffer.concat(parts);
  if (content.length < 0x80) {
    return Buffer.concat([Buffer.from([tag, content.length]), content]);
  }
  const hex = content.length.toString(16);
  const length = Buffer.from(
    hex.padStart(hex.length + (hex.length % 2), "0"),
    "hex",
  );
  return Buffer.concat([
    Buffer.from([tag, 0x80 | length.length]),
    length,
    content,
  ]);
};
const sequence = (...parts: Buffer[]) => tlv(0x30, ...parts);
const set = (...parts: Buffer[]) => tlv(0x31, ...parts);
/** `bytes` is a positive number without a leading zero. */
const integer = (...bytes: number[]) => tlv(0x02, Buffer.from(bytes));
const octets = (content: Buffer) => tlv(0x04, content);
const utf8 = (text: string) => tlv(0x0c, Buffer.from(text));
const bits = (content: Buffer, unused = 0) =>
  tlv(0x03, Buffer.from([unused]), content);
const yes = tlv(0x01, Buffer.from([0xff]));
/** Context tag that wraps whole elements. */
const context = (tag: number, ...parts: Buffer[]) => tlv(0xa0 | tag, ...parts);
/** Context tag in place of a string's own tag. */
const contextText = (tag: number, text: string) =>
  tlv(0x80 | tag, Buffer.from(text, "ascii"));

const oid = (dotted: string): Buffer => {
  const [first = 0, second = 0, ...rest] = dotted.split(".").map(Number);
  const base128 = (value: number): number[] => {
    const digits = [value & 0x7f];
    for (let left = value >>> 7; left > 0; left >>>= 7) {
      digits.unshift((left & 0x7f) | 0x80);
    }
    return digits;
  };
  return tlv(
    0x06,
    Buffer.from([first * 40 + second, ...rest].flatMap(base128)),
  );
};

/** Two-digit years end with 2049 (RFC 5280, 4.1.2.5). */
const time = (date: Date): Buffer => {
  const digits = `${date.toISOString().replaceAll(/[-:T]/g, "").slice(0, 14)}Z`;
  return date.getUTCFullYear() < 2050
    ? tlv(0x17, Buffer.from(digits.slice(2)))
    : tlv(0x18, Buffer.from(digits));
};

// ---- certificates ----

export const certificatePemOf = (der: Buffer): string => {
  const lines = der.toString("base64").match(/.{1,64}/g) ?? [];
  return `-----BEGIN CERTIFICATE-----\n${lines.join("\n")}\n-----END CERTIFICATE-----\n`;
};

const ecdsaWithSha256 = sequence(oid("1.2.840.10045.4.3.2"));

const extension = (id: string, value: Buffer, critical = false) =>
  sequence(oid(id), ...(critical ? [yes] : []), octets(value));
const basicConstraintsOfAuthority = extension(
  "2.5.29.19",
  sequence(yes, integer(0)),
  true,
);
const keyCertSign = extension("2.5.29.15", bits(Buffer.from([0x04]), 2), true);
const digitalSignature = extension(
  "2.5.29.15",
  bits(Buffer.from([0x80]), 7),
  true,
);
const extendedKeyUsage = (purpose: string) =>
  extension("2.5.29.37", sequence(oid(purpose)));
const serverAuth = extendedKeyUsage("1.3.6.1.5.5.7.3.1");
const clientAuth = extendedKeyUsage("1.3.6.1.5.5.7.3.2");
const subjectAltName = (name: Buffer) => extension("2.5.29.17", sequence(name));

const commonName = (text: string) =>
  sequence(set(sequence(oid("2.5.4.3"), utf8(text))));

const serialNumber = (): Buffer => {
  const bytes = randomBytes(16);
  // A clear top bit keeps it positive, the next one keeps it 16 bytes long.
  bytes[0] = ((bytes[0] ?? 0) & 0x7f) | 0x40;
  return tlv(0x02, bytes);
};

const signedCertificate = (fields: {
  issuer: string;
  issuerKey: KeyObject;
  subject: string;
  subjectKey: KeyObject;
  validFrom: Date;
  validTo: Date;
  extensions: Buffer[];
}): string => {
  const signed = sequence(
    context(0, integer(2)),
    serialNumber(),
    ecdsaWithSha256,
    commonName(fields.issuer),
    sequence(time(fields.validFrom), time(fields.validTo)),
    commonName(fields.subject),
    fields.subjectKey.export({ type: "spki", format: "der" }),
    context(3, sequence(...fields.extensions)),
  );
  const der = sequence(
    signed,
    ecdsaWithSha256,
    bits(sign("sha256", signed, fields.issuerKey)),
  );
  return certificatePemOf(der);
};

const newKeyPair = () =>
  generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const pemOf = (key: KeyObject) =>
  key.export({ type: "pkcs8", format: "pem" }).toString();

export const createAuthority = (
  now: Date,
): { certificate: string; privateKeyPem: string } => {
  const { publicKey, privateKey } = newKeyPair();
  const keyId = Buffer.from(keyHashOf(publicKey), "base64url")
    .toString("hex")
    .slice(0, 8);
  const name = `Rebroid agents ${keyId}`;
  const validFrom = new Date(now.getTime() - DAY_MS);
  const validTo = new Date(validFrom);
  validTo.setUTCFullYear(validTo.getUTCFullYear() + AUTHORITY_YEARS);
  const certificate = signedCertificate({
    issuer: name,
    issuerKey: privateKey,
    subject: name,
    subjectKey: publicKey,
    validFrom,
    validTo,
    extensions: [basicConstraintsOfAuthority, keyCertSign],
  });
  return { certificate, privateKeyPem: pemOf(privateKey) };
};

export const loadAuthority = (
  certificate: string,
  privateKeyPem: string,
): Authority => {
  const parsed = new X509Certificate(certificate);
  const privateKey = createPrivateKey(privateKeyPem);
  if (!parsed.checkPrivateKey(privateKey)) {
    throw new Error(
      "The agent authority's key does not match its certificate.",
    );
  }
  return { certificate, privateKey, fingerprint: sha256(parsed.raw) };
};

/** A certificate for a connection's end, valid as long as the authority. */
const issue = (
  authority: Authority,
  subject: string,
  subjectKey: KeyObject,
  extensions: Buffer[],
): string => {
  const issuer = new X509Certificate(authority.certificate);
  return signedCertificate({
    issuer: issuer.subject.replace(/^CN=/, ""),
    issuerKey: authority.privateKey,
    subject,
    subjectKey,
    validFrom: issuer.validFromDate,
    validTo: issuer.validToDate,
    extensions: [digitalSignature, ...extensions],
  });
};

export const issueServerCertificate = (
  authority: Authority,
): { certificate: string; privateKey: string } => {
  const { publicKey, privateKey } = newKeyPair();
  const certificate = issue(authority, "Rebroid orchestrator", publicKey, [
    serverAuth,
    subjectAltName(contextText(2, ORCHESTRATOR_NAME)),
  ]);
  return { certificate, privateKey: pemOf(privateKey) };
};

export const issueAgentCertificate = (
  authority: Authority,
  input: { hostId: string; publicKey: KeyObject },
): string =>
  issue(authority, input.hostId, agentKeyOf(input.publicKey), [
    clientAuth,
    subjectAltName(contextText(6, subjectUriOf(input.hostId))),
  ]);
