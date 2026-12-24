import {
  generateKeyPairSync,
  type KeyObject,
  randomBytes,
  sign,
  X509Certificate,
} from 'node:crypto';
import { der } from './der';

/** A certificate made for a spec, with its private key. */
export interface TestCertificate {
  name: string;
  key: KeyObject;
  raw: Buffer;
  /** What `tls` takes. */
  cert: string;
  /** Its SHA-256 in lower-case hexadecimal. */
  fingerprint: string;
}

const tag = {
  integer: 0x02,
  bitString: 0x03,
  oid: 0x06,
  utf8String: 0x0c,
  utcTime: 0x17,
  sequence: 0x30,
  set: 0x31,
  version: 0xa0,
} as const;

// SEQUENCE { ecdsa-with-SHA256 }
const signatureAlgorithm = Buffer.from('300a06082a8648ce3d040302', 'hex');
const commonName = der(tag.oid, Buffer.from('550403', 'hex'));

const nameOf = (name: string) =>
  der(
    tag.sequence,
    der(
      tag.set,
      der(tag.sequence, commonName, der(tag.utf8String, Buffer.from(name))),
    ),
  );

/** A new certificate, signed by itself as Windows signs its RDP server's, or by `issuer`. */
export const testCertificate = (
  name = 'guest',
  issuer?: TestCertificate,
): TestCertificate => {
  const { privateKey, publicKey } = generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
  });
  const toSign = der(
    tag.sequence,
    der(tag.version, der(tag.integer, Buffer.from([2]))),
    der(tag.integer, Buffer.from([1]), randomBytes(8)),
    signatureAlgorithm,
    nameOf(issuer?.name ?? name),
    der(
      tag.sequence,
      der(tag.utcTime, Buffer.from('200101000000Z')),
      der(tag.utcTime, Buffer.from('490101000000Z')),
    ),
    nameOf(name),
    publicKey.export({ type: 'spki', format: 'der' }),
  );
  const signature = sign('sha256', toSign, issuer?.key ?? privateKey);
  const raw = der(
    tag.sequence,
    toSign,
    signatureAlgorithm,
    der(tag.bitString, Buffer.from([0]), signature),
  );
  const certificate = new X509Certificate(raw);
  return {
    name,
    key: privateKey,
    raw,
    cert: certificate.toString(),
    fingerprint: certificate.fingerprint256.replaceAll(':', '').toLowerCase(),
  };
};
