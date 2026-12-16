// Throwaway X.509 certificates for TLS tests, built with node:crypto only.
// EC P-256 keys signed with ecdsa-with-SHA256; valid from an hour ago for a day.
import {
  generateKeyPairSync,
  randomBytes,
  sign,
  type KeyObject,
} from "node:crypto";

export interface TestCertificate {
  /** PEM certificate. */
  cert: string;
  /** PEM PKCS#8 private key. */
  key: string;
}

interface Issuer {
  name: string;
  privateKey: KeyObject;
}

export interface TestAuthority extends TestCertificate {
  /** Issues a leaf certificate for `commonName`, valid for localhost and 127.0.0.1. */
  issue(commonName: string): TestCertificate;
}

const tlv = (tag: number, content: Buffer): Buffer => {
  const length = content.length;
  let header: Buffer;
  if (length < 0x80) header = Buffer.from([tag, length]);
  else if (length < 0x100) header = Buffer.from([tag, 0x81, length]);
  else header = Buffer.from([tag, 0x82, length >> 8, length & 0xff]);
  return Buffer.concat([header, content]);
};

const sequence = (...items: Buffer[]) => tlv(0x30, Buffer.concat(items));
const set = (...items: Buffer[]) => tlv(0x31, Buffer.concat(items));
const octetString = (content: Buffer) => tlv(0x04, content);
const bitString = (content: Buffer, unusedBits = 0) =>
  tlv(0x03, Buffer.concat([Buffer.from([unusedBits]), content]));
const boolean = (value: boolean) => tlv(0x01, Buffer.from([value ? 0xff : 0]));
const explicit = (tagNumber: number, content: Buffer) =>
  tlv(0xa0 + tagNumber, content);

const integer = (bytes: Buffer): Buffer => {
  let content = bytes;
  while (content.length > 1 && content[0] === 0 && (content[1]! & 0x80) === 0) {
    content = content.subarray(1);
  }
  if ((content[0]! & 0x80) !== 0)
    content = Buffer.concat([Buffer.from([0]), content]);
  return tlv(0x02, content);
};

const objectIdentifier = (dotted: string): Buffer => {
  const [first = 0, second = 0, ...rest] = dotted.split(".").map(Number);
  const bytes = [first * 40 + second];
  for (const arc of rest) {
    const chunk = [arc & 0x7f];
    for (let value = arc >> 7; value > 0; value >>= 7) {
      chunk.unshift((value & 0x7f) | 0x80);
    }
    bytes.push(...chunk);
  }
  return tlv(0x06, Buffer.from(bytes));
};

const utcTime = (date: Date): Buffer => {
  const text = date.toISOString().replace(/[-:T]/g, "").slice(2, 14);
  return tlv(0x17, Buffer.from(`${text}Z`, "ascii"));
};

const name = (commonName: string): Buffer =>
  sequence(
    set(
      sequence(objectIdentifier("2.5.4.3"), tlv(0x0c, Buffer.from(commonName))),
    ),
  );

const extension = (oid: string, critical: boolean, value: Buffer): Buffer =>
  sequence(
    objectIdentifier(oid),
    ...(critical ? [boolean(true)] : []),
    octetString(value),
  );

const ECDSA_WITH_SHA256 = sequence(objectIdentifier("1.2.840.10045.4.3.2"));

function certificate(
  subject: string,
  publicKey: KeyObject,
  issuer: Issuer,
  extensions: Buffer[],
): string {
  const now = Date.now();
  const serial = randomBytes(8);
  serial[0]! &= 0x7f;
  const tbs = sequence(
    explicit(0, integer(Buffer.from([2]))),
    integer(serial),
    ECDSA_WITH_SHA256,
    name(issuer.name),
    sequence(
      utcTime(new Date(now - 3_600_000)),
      utcTime(new Date(now + 86_400_000)),
    ),
    name(subject),
    publicKey.export({ type: "spki", format: "der" }),
    explicit(3, sequence(...extensions)),
  );
  const signature = sign("sha256", tbs, issuer.privateKey);
  const der = sequence(tbs, ECDSA_WITH_SHA256, bitString(signature));
  const lines = der.toString("base64").match(/.{1,64}/g) ?? [];
  return `-----BEGIN CERTIFICATE-----\n${lines.join("\n")}\n-----END CERTIFICATE-----\n`;
}

const newKeyPair = () => generateKeyPairSync("ec", { namedCurve: "P-256" });

const pkcs8 = (key: KeyObject): string =>
  key.export({ type: "pkcs8", format: "pem" }).toString();

/** Creates a self-signed certificate authority. */
export function createTestAuthority(commonName = "Test CA"): TestAuthority {
  const { privateKey, publicKey } = newKeyPair();
  const issuer: Issuer = { name: commonName, privateKey };
  const cert = certificate(commonName, publicKey, issuer, [
    extension("2.5.29.19", true, sequence(boolean(true))),
    // keyCertSign and cRLSign.
    extension("2.5.29.15", true, bitString(Buffer.from([0x06]), 1)),
  ]);
  return {
    cert,
    key: pkcs8(privateKey),
    issue(leafName) {
      const leaf = newKeyPair();
      const subjectAltName = sequence(
        tlv(0x82, Buffer.from("localhost")),
        tlv(0x87, Buffer.from([127, 0, 0, 1])),
      );
      return {
        cert: certificate(leafName, leaf.publicKey, issuer, [
          extension("2.5.29.19", true, sequence()),
          extension("2.5.29.17", false, subjectAltName),
        ]),
        key: pkcs8(leaf.privateKey),
      };
    },
  };
}
