import { X509Certificate } from 'node:crypto';
import { once } from 'node:events';
import type { Duplex } from 'node:stream';
import { connect, type TLSSocket } from 'node:tls';
import type { ConsoleCloseReason } from '../console-close-reasons';
import { ConsoleFailure } from '../console-failure';
import { abortable } from '../../common/abortable';
import {
  decodeRequest,
  encodeResponse,
  RdCleanPathSyntaxError,
  rdCleanPathErrors,
  type RdCleanPathErrorCode,
} from './rdcleanpath';

/** For everything from the browser's request to its answer. */
export const rdpHandshakeMs = 15_000;

/** The browser's client gets no address: it has no use for one. */
const serverAddress = 'guest:3389';

const maxChainLength = 10;

/** Why the handshake failed, for the browser's client and as the close reason. */
export class RdpHandshakeError extends ConsoleFailure {
  constructor(
    readonly code: RdCleanPathErrorCode,
    closeReason: ConsoleCloseReason = 'upstream_failed',
    /** The guest's answer, when it refused the connection. */
    readonly x224?: Buffer,
  ) {
    super(closeReason);
    this.name = 'RdpHandshakeError';
  }
}

export interface RdpHandshakeOptions {
  /** The browser's RDCleanPath request, once it is there. */
  request: Promise<Buffer>;
  /** Fails with a `ConsoleFailure` when it knows why. Anything else means that the server is unreachable. */
  openGuest: (signal: AbortSignal) => Promise<Duplex>;
  /** Fails with a `RdpHandshakeError` for a certificate that is not trusted. */
  checkCertificate: (fingerprint: string) => Promise<void>;
  signal: AbortSignal;
}

export interface RdpHandshake {
  /** The TLS session with the guest's RDP server. The caller destroys it. */
  guest: TLSSocket;
  /** The SHA-256 of its certificate, in lower-case hexadecimal. */
  fingerprint: string;
  /** What the browser is answered. */
  answer: Buffer;
}

// ---- the guest's first message ----

/** A TPKT, the frame of the first messages: version 3, a reserved byte and the length of it all. */
const tpkt = { version: 3, headerBytes: 4, minBytes: 7, maxBytes: 1_024 };

/** The length of the TPKT that starts with `header`, or null when it is not one that starts a session. */
const tpktLength = (header: Buffer): number | null => {
  const length = header.readUInt16BE(2);
  return header[0] === tpkt.version &&
    length >= tpkt.minBytes &&
    length <= tpkt.maxBytes
    ? length
    : null;
};

const isTpkt = (bytes: Buffer) =>
  bytes.length >= tpkt.headerBytes && tpktLength(bytes) === bytes.length;

/** The next `length` bytes, leaving what follows them in the stream. */
const readExactly = (
  stream: Duplex,
  length: number,
  signal: AbortSignal,
): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    signal.throwIfAborted();
    /** Whether the stream gave the bytes, or never will. */
    const read = (): boolean => {
      const bytes = stream.read(length) as Buffer | null;
      if (bytes?.length === length) {
        resolve(bytes);
        return true;
      }
      // Fewer bytes are the rest of a stream that ended early.
      if (!bytes && !stream.readableEnded && !stream.destroyed) return false;
      reject(new RdpHandshakeError(rdCleanPathErrors.unreachable));
      return true;
    };
    if (read()) return;
    // The listener stays while it waits: a new one is called at once for bytes
    // that are not enough, again and again, and nothing else would ever run.
    const onChange = () => {
      if (read()) stop();
    };
    const onAbort = () => {
      stop();
      reject(signal.reason as Error);
    };
    const stop = () => {
      for (const event of ['readable', 'end', 'close']) {
        stream.off(event, onChange);
      }
      signal.removeEventListener('abort', onAbort);
    };
    for (const event of ['readable', 'end', 'close']) {
      stream.on(event, onChange);
    }
    signal.addEventListener('abort', onAbort, { once: true });
  });

const readTpkt = async (
  stream: Duplex,
  signal: AbortSignal,
): Promise<Buffer> => {
  const header = await readExactly(stream, tpkt.headerBytes, signal);
  const length = tpktLength(header);
  if (length === null) throw new RdpHandshakeError(rdCleanPathErrors.general);
  const body = await readExactly(stream, length - tpkt.headerBytes, signal);
  return Buffer.concat([header, body]);
};

const connectionConfirm = 0xd0;
const negotiationResponse = 2;
const negotiationFailure = 3;
/** TLS, CredSSP and CredSSP with early authorization. RDP's own encryption is refused. */
const securityProtocols: ReadonlySet<number> = new Set([1, 2, 8]);

/** Throws unless the guest confirmed the connection and will speak TLS next. */
const assertNegotiated = (confirm: Buffer) => {
  // TPKT (4), length, type, two references (4) and class of X.224, then the negotiation (8).
  const negotiation = confirm.subarray(11);
  if (confirm[5] !== connectionConfirm || negotiation.length < 8) {
    throw new RdpHandshakeError(rdCleanPathErrors.general);
  }
  if (negotiation[0] === negotiationFailure) {
    throw new RdpHandshakeError(
      rdCleanPathErrors.negotiation,
      'upstream_failed',
      confirm,
    );
  }
  if (
    negotiation[0] !== negotiationResponse ||
    !securityProtocols.has(negotiation.readUInt32LE(4))
  ) {
    throw new RdpHandshakeError(rdCleanPathErrors.general);
  }
};

/** Sends a client's first message and reads the answer. */
const askToConnect = async (
  stream: Duplex,
  x224: Buffer,
  signal: AbortSignal,
): Promise<Buffer> => {
  // A connection that fails is seen by who reads it.
  stream.on('error', () => undefined);
  stream.write(x224);
  const confirm = await readTpkt(stream, signal);
  assertNegotiated(confirm);
  return confirm;
};

// ---- TLS ----

const openTls = async (
  stream: Duplex,
  signal: AbortSignal,
): Promise<TLSSocket> => {
  // Guests sign their own certificate, so it is compared with the pinned one instead of being verified.
  const guest = connect({
    socket: stream,
    rejectUnauthorized: false,
    minVersion: 'TLSv1.2',
  });
  // Every later failure is seen as `close`.
  guest.on('error', () => undefined);
  const waiting = new AbortController();
  const until = { signal: AbortSignal.any([signal, waiting.signal]) };
  try {
    await Promise.race([
      once(guest, 'secureConnect', until),
      once(guest, 'close', until).then(() => {
        throw new RdpHandshakeError(rdCleanPathErrors.tls);
      }),
    ]);
    return guest;
  } catch (error) {
    guest.destroy();
    throw error;
  } finally {
    waiting.abort();
  }
};

/** What the guest presented, its own certificate first. */
const chainOf = (guest: TLSSocket): X509Certificate[] => {
  const chain: X509Certificate[] = [];
  let next = guest.getPeerX509Certificate();
  while (next && chain.length < maxChainLength) {
    const certificate = next;
    // A certificate that signed itself names itself as its issuer.
    if (chain.some(({ raw }) => raw.equals(certificate.raw))) break;
    chain.push(certificate);
    next = certificate.issuerCertificate;
  }
  return chain;
};

const fingerprintOf = ({ fingerprint256 }: X509Certificate) =>
  fingerprint256.replaceAll(':', '').toLowerCase();

// ---- the handshake ----

/** What a failed step is told as. */
export const failureOf = (
  error: unknown,
  otherwise: RdCleanPathErrorCode = rdCleanPathErrors.general,
): RdpHandshakeError => {
  if (error instanceof RdpHandshakeError) return error;
  if (error instanceof RdCleanPathSyntaxError) {
    return new RdpHandshakeError(rdCleanPathErrors.general, 'protocol_error');
  }
  if (error instanceof ConsoleFailure) {
    return new RdpHandshakeError(rdCleanPathErrors.general, error.closeReason);
  }
  return new RdpHandshakeError(otherwise);
};

/**
 * Opens an RDP session with the guest for a browser: reads the browser's
 * request, hands its first RDP message to the guest, and opens TLS on the
 * connection. Signing in is between the browser and the guest.
 *
 * Fails with the signal's reason, or with a `RdpHandshakeError` within
 * `rdpHandshakeMs`. Nothing stays open then.
 */
export const performRdpHandshake = async ({
  request,
  openGuest,
  checkCertificate,
  signal,
}: RdpHandshakeOptions): Promise<RdpHandshake> => {
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), rdpHandshakeMs);
  const within = AbortSignal.any([signal, deadline.signal]);
  /** What an error without a code of its own means at this point. */
  let otherwise: RdCleanPathErrorCode = rdCleanPathErrors.general;
  let stream: Duplex | undefined;
  let guest: TLSSocket | undefined;
  try {
    const { x224 } = decodeRequest(await abortable(request, within));
    // It goes to the guest as it is, so it must at least be one whole message.
    if (!isTpkt(x224)) {
      throw new RdCleanPathSyntaxError('no connection request');
    }
    otherwise = rdCleanPathErrors.unreachable;
    stream = await openGuest(within);
    const confirm = await askToConnect(stream, x224, within);
    otherwise = rdCleanPathErrors.tls;
    guest = await openTls(stream, within);
    const chain = chainOf(guest);
    if (chain.length === 0) throw new RdpHandshakeError(rdCleanPathErrors.tls);
    const fingerprint = fingerprintOf(chain[0]);
    await checkCertificate(fingerprint);
    return {
      guest,
      fingerprint,
      answer: encodeResponse({
        serverAddress,
        x224: confirm,
        chain: chain.map(({ raw }) => raw),
      }),
    };
  } catch (error) {
    guest?.destroy();
    stream?.destroy();
    signal.throwIfAborted();
    throw failureOf(error, otherwise);
  } finally {
    clearTimeout(timer);
  }
};

// ---- a look at the server ----

/** What a client sends first that takes TLS, CredSSP and CredSSP with early authorization. */
const connectionRequest = Buffer.from(
  '030000130ee00000000000010008000b000000',
  'hex',
);

/**
 * Connects to an RDP server up to its certificate, where a sign-in would
 * start. Takes over the stream and closes it.
 */
export const lookAtRdpServer = async (
  stream: Duplex,
  signal: AbortSignal,
): Promise<{ fingerprint: string; name: string | null }> => {
  let guest: TLSSocket | undefined;
  try {
    await askToConnect(stream, connectionRequest, signal);
    guest = await openTls(stream, signal);
    const [certificate] = chainOf(guest);
    if (!certificate) throw new RdpHandshakeError(rdCleanPathErrors.tls);
    return {
      fingerprint: fingerprintOf(certificate),
      // Windows puts the name of the computer there.
      name: /^CN=(.+)$/m.exec(certificate.subject)?.[1] ?? null,
    };
  } finally {
    guest?.destroy();
    stream.destroy();
  }
};
