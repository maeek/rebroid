import { type Duplex, duplexPair } from 'node:stream';
import { createSecureContext, TLSSocket } from 'node:tls';
import { type TestCertificate, testCertificate } from './test-certificate';

const tpkt = (content: Uint8Array) => {
  const header = Buffer.from([3, 0, 0, 0]);
  header.writeUInt16BE(4 + content.length, 2);
  return Buffer.concat([header, content]);
};

const u32 = (value: number) => {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32LE(value);
  return bytes;
};

/** A client's first RDP message, which offers TLS and CredSSP. */
export const connectionRequest = tpkt(
  Buffer.from([14, 0xe0, 0, 0, 0, 0, 0, 1, 0, 8, 0, 3, 0, 0, 0]),
);

const confirm = (type: number, value: number) =>
  tpkt(
    Buffer.concat([
      Buffer.from([14, 0xd0, 0, 0, 0x12, 0x34, 0, type, 0, 8, 0]),
      u32(value),
    ]),
  );

/** A guest's answer that chooses a security protocol: 0 RDP, 1 TLS, 2 CredSSP, 8 CredSSP with early authorization. */
export const connectionConfirm = (protocol = 2) => confirm(2, protocol);
/** A guest's refusal, 5 for a guest that requires CredSSP. */
export const negotiationFailure = (code = 5) => confirm(3, code);
/** The answer of a server from before security protocols were negotiated. */
export const oldConfirm = tpkt(Buffer.from([6, 0xd0, 0, 0, 0x12, 0x34, 0]));

export interface FakeRdpGuestOptions {
  certificate?: TestCertificate;
  /** What it presents after its own certificate. */
  issuers?: TestCertificate[];
  /** Answers the client's first message; null says nothing. By default it chooses CredSSP. */
  answer?: Buffer | null;
  /** Sends the answer one byte at a time. */
  splitsAnswer?: boolean;
  /** Ends the connection where TLS would start. */
  refusesTls?: boolean;
  maxTlsVersion?: 'TLSv1.1' | 'TLSv1.2' | 'TLSv1.3';
}

/**
 * The RDP server of a guest, in memory: it reads one message, answers it and
 * speaks TLS. After that it keeps what it gets, and `tls` sends.
 */
export class FakeRdpGuest {
  certificate: TestCertificate;
  /** The first message of every client that connected. */
  readonly requests: Buffer[] = [];
  /** What clients sent through TLS. */
  received = Buffer.alloc(0);
  /** The server's end of the newest TLS session. */
  tls: TLSSocket | null = null;
  /** The client's ends, oldest first. */
  readonly connections: Duplex[] = [];

  constructor(private readonly options: FakeRdpGuestOptions = {}) {
    this.certificate = options.certificate ?? testCertificate();
  }

  /** A connection to its RDP port. */
  connect(): Duplex {
    const [client, server] = duplexPair();
    // As over a network, nothing arrives while it is still being sent.
    const write = client._write.bind(client);
    client._write = (...args) => setImmediate(() => write(...args));
    this.connections.push(client);
    server.on('error', () => undefined);
    server.once('data', (request: Buffer) => {
      server.pause();
      this.requests.push(request);
      const { answer = connectionConfirm(), splitsAnswer } = this.options;
      if (!answer) return;
      if (splitsAnswer) {
        for (const byte of answer) server.write(Buffer.from([byte]));
      } else {
        server.write(answer);
      }
      if (this.options.refusesTls) server.end();
      else this.startTls(server);
    });
    return client;
  }

  private startTls(server: Duplex) {
    const { issuers = [], maxTlsVersion } = this.options;
    const { key, cert } = this.certificate;
    const tls = new TLSSocket(server, {
      isServer: true,
      secureContext: createSecureContext({
        key: key.export({ type: 'pkcs8', format: 'pem' }),
        cert: [cert, ...issuers.map((issuer) => issuer.cert)].join('\n'),
        ...(maxTlsVersion && {
          minVersion: 'TLSv1',
          maxVersion: maxTlsVersion,
        }),
      }),
    });
    tls.on('error', () => undefined);
    tls.on('data', (chunk: Buffer) => {
      this.received = Buffer.concat([this.received, chunk]);
    });
    this.tls = tls;
  }
}
