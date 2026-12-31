import type { Client, ParsedKey } from 'ssh2';

/** What OpenSSH appends to the type of a key for a certificate of it. */
const certificateSuffix = '-cert-v01@openssh.com';
const keyTypes: ReadonlySet<string> = new Set([
  'ssh-ed25519',
  'ecdsa-sha2-nistp256',
  'ecdsa-sha2-nistp384',
  'ecdsa-sha2-nistp521',
  'ssh-rsa',
]);
/** How many fields the public key has in a certificate, after its type. */
const keyFieldsOf = (type: string) => (type === 'ssh-ed25519' ? 1 : 2);

/** The other kind is for host keys. */
const userCertificate = 1;
const forever = 0xffff_ffff_ffff_ffffn;
/** The last moment that a `Date` can be. */
const latestSecond = 8_640_000_000_000n;

export interface SshCertificate {
  /** As it is sent to a server. */
  blob: Buffer;
  /** The public key that it is for, as `getPublicSSH` gives it. */
  publicKey: Buffer;
  /** Null when it does not expire. */
  validUntil: Date | null;
}

const stringField = (value: string | Buffer): Buffer => {
  const bytes = Buffer.from(value as string);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(bytes.length);
  return Buffer.concat([length, bytes]);
};

/** Reads the fields of a certificate in turn. Throws for one that is cut short. */
class Fields {
  at = 0;

  constructor(private readonly bytes: Buffer) {}

  string(): Buffer {
    const start = this.at + 4;
    const end = start + this.bytes.readUInt32BE(this.at);
    if (end > this.bytes.length) throw new RangeError('A field is cut short.');
    this.at = end;
    return this.bytes.subarray(start, end);
  }

  uint32(): number {
    this.at += 4;
    return this.bytes.readUInt32BE(this.at - 4);
  }

  uint64(): bigint {
    this.at += 8;
    return this.bytes.readBigUInt64BE(this.at - 8);
  }
}

/**
 * Reads an OpenSSH user certificate, the content of a `-cert.pub` file. Null
 * for anything else. Whether its signature counts is up to the server.
 */
export const readSshCertificate = (text: string): SshCertificate | null => {
  const [name, encoded] = text.trim().split(/\s+/, 2);
  if (!name?.endsWith(certificateSuffix) || !encoded) return null;
  const type = name.slice(0, -certificateSuffix.length);
  if (!keyTypes.has(type)) return null;
  const blob = Buffer.from(encoded, 'base64');
  try {
    const fields = new Fields(blob);
    if (fields.string().toString('latin1') !== name) return null;
    // A random number.
    fields.string();
    const keyStart = fields.at;
    for (let count = keyFieldsOf(type); count > 0; count -= 1) fields.string();
    const publicKey = Buffer.concat([
      stringField(type),
      blob.subarray(keyStart, fields.at),
    ]);
    // The serial number.
    fields.uint64();
    if (fields.uint32() !== userCertificate) return null;
    // Its id and the accounts that it is for.
    fields.string();
    fields.string();
    // From when it is valid. The clock of the server decides.
    fields.uint64();
    const until = fields.uint64();
    // The options, the extensions, a reserved field, and who signed it.
    for (let count = 5; count > 0; count -= 1) fields.string();
    return {
      blob,
      publicKey,
      validUntil:
        until === forever || until > latestSecond
          ? null
          : new Date(Number(until) * 1_000),
    };
  } catch {
    return null;
  }
};

export const isExpired = ({ validUntil }: SshCertificate): boolean =>
  validUntil !== null && validUntil.getTime() <= Date.now();

/** The certificate that each key signs in with. */
const certificates = new WeakMap<ParsedKey, Buffer>();

/** Signs in with the certificate from now on wherever the key is used on a client that `useCertificates` prepared. */
export const setCertificate = (key: ParsedKey, { blob }: SshCertificate) => {
  certificates.set(key, blob);
};

// ---- ssh2 ----
// It has no way to sign in with a certificate, so this uses parts of it that
// another version may change. The version is pinned in the catalog, and the
// spec beside this file says when they are gone.

/** Two numbers from the DER that OpenSSL signs with, as SSH writes them. */
const ecdsaSignatureOf = (der: Buffer): Buffer => {
  // A sequence, whose length takes a second byte for the longest keys.
  let at = der[1] === 0x81 ? 3 : 2;
  const number = () => {
    const length = der[at + 1];
    const value = der.subarray(at + 2, at + 2 + length);
    at += 2 + length;
    return stringField(value);
  };
  return Buffer.concat([number(), number()]);
};

type SignWith = (data: Buffer, sign: (signature: Buffer) => void) => void;

/** What of ssh2's client side is used here. */
interface AuthProtocol {
  authPK(
    username: string,
    key: ParsedKey,
    algorithm: string | undefined,
    sign?: SignWith,
  ): void;
  /** The methods that wait for an answer. */
  _authsQueue: string[];
  _kex: { sessionID: Buffer };
  /** Set while the keys of the connection are renewed, when nothing else is sent. */
  _kexinit?: Buffer;
  _queue?: Buffer[];
  _packetRW: {
    write: {
      allocStart: number;
      alloc(bytes: number): Buffer;
      finalize(packet: Buffer): Buffer;
    };
  };
  _cipher: { encrypt(packet: Buffer): void };
}

const userAuthRequest = 50;

const send = (protocol: AuthProtocol, payload: Buffer) => {
  const { write } = protocol._packetRW;
  const packet = write.alloc(payload.length);
  packet.set(payload, write.allocStart);
  const finished = write.finalize(packet);
  if (protocol._kexinit === undefined) protocol._cipher.encrypt(finished);
  else (protocol._queue ??= []).push(finished);
};

/**
 * Lets the client sign in with certificates, which ssh2 does not know. Its own
 * message would name the certificate also as what made the signature, where a
 * server expects the plain algorithm of the key.
 */
export const useCertificates = (client: Client) => {
  const { _protocol: protocol } = client as unknown as {
    _protocol: AuthProtocol;
  };
  const authPlainKey = protocol.authPK.bind(protocol);
  protocol.authPK = (username, key, chosen, sign) => {
    const certificate = certificates.get(key);
    if (!certificate) {
      authPlainKey(username, key, chosen, sign);
      return;
    }
    const algorithm = chosen ?? key.type;
    const request = Buffer.concat([
      Buffer.from([userAuthRequest]),
      stringField(username),
      stringField('ssh-connection'),
      stringField('publickey'),
      Buffer.from([sign ? 1 : 0]),
      stringField(`${algorithm}${certificateSuffix}`),
      stringField(certificate),
    ]);
    if (!sign) {
      protocol._authsQueue.push('publickey');
      send(protocol, request);
      return;
    }
    const signed = Buffer.concat([
      stringField(protocol._kex.sessionID),
      request,
    ]);
    sign(signed, (made) => {
      const signature = algorithm.startsWith('ecdsa-')
        ? ecdsaSignatureOf(made)
        : made;
      protocol._authsQueue.push('publickey');
      send(
        protocol,
        Buffer.concat([
          request,
          stringField(
            Buffer.concat([stringField(algorithm), stringField(signature)]),
          ),
        ]),
      );
    });
  };
};
