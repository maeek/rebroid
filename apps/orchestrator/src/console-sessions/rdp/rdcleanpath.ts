import { isUtf8 } from 'node:buffer';

/**
 * RDCleanPath, the two messages in front of an RDP session from a browser,
 * which cannot open TLS on a TCP connection itself: it sends its first RDP
 * message, and is answered with the server's and the certificates of the TLS
 * session that Rebroid opened. Each is one DER value: a SEQUENCE of fields
 * with EXPLICIT context tags.
 */

/** A longer request is refused. */
export const maxRequestBytes = 64 * 1024;

/** Why a session did not open, as the browser's RDP client is told. */
export const rdCleanPathErrors = {
  general: 1,
  /** The guest refused every security protocol that the client offered. */
  negotiation: 2,
  unreachable: 103,
  tls: 105,
  certificateChanged: 0x4001,
  workflow: 0x4002,
} as const;

export type RdCleanPathErrorCode =
  (typeof rdCleanPathErrors)[keyof typeof rdCleanPathErrors];

/** The browser sent something that is not a request. */
export class RdCleanPathSyntaxError extends Error {
  constructor(problem: string) {
    super(`The RDCleanPath request is not valid: ${problem}.`);
    this.name = 'RdCleanPathSyntaxError';
  }
}

const tags = {
  integer: 0x02,
  octetString: 0x04,
  utf8String: 0x0c,
  sequence: 0x30,
} as const;

/** The tag of field `[index]`: context-specific and constructed. */
const fieldTag = (index: number) => 0xa0 + index;

const versionBytes = Buffer.from([0x0d, 0x3e]); // 3390

const x224Field = 6;

/** The type of each field a request may have. The others belong to an answer. */
const requestFields: ReadonlyMap<number, number> = new Map([
  [0, tags.integer], // version
  [2, tags.utf8String], // destination
  [3, tags.utf8String], // proxy_auth
  [4, tags.utf8String], // server_auth
  [5, tags.utf8String], // preconnection_blob
  [x224Field, tags.octetString],
]);

// ---- reading ----

/** Where the content of the element at `offset` starts and ends, or null when its header is not complete. */
const boundsAt = (
  bytes: Buffer,
  offset: number,
): { start: number; end: number } | null => {
  if (bytes.length < offset + 2) return null;
  const first = bytes[offset + 1];
  if (first < 0x80) {
    return { start: offset + 2, end: offset + 2 + first };
  }
  // No bytes of length is BER's indefinite form; two are enough for the limit.
  const size = first - 0x80;
  if (size === 0) throw new RdCleanPathSyntaxError('indefinite length');
  if (size > 2) throw new RdCleanPathSyntaxError('too long');
  const start = offset + 2 + size;
  if (bytes.length < start) return null;
  const length = bytes.readUIntBE(offset + 2, size);
  if (length < (size === 1 ? 0x80 : 0x100)) {
    throw new RdCleanPathSyntaxError('length not in its shortest form');
  }
  return { start, end: start + length };
};

const elementAt = (bytes: Buffer, offset: number) => {
  const bounds = boundsAt(bytes, offset);
  if (!bounds || bounds.end > bytes.length) {
    throw new RdCleanPathSyntaxError('truncated');
  }
  return {
    tag: bytes[offset],
    content: bytes.subarray(bounds.start, bounds.end),
    end: bounds.end,
  };
};

/** The one element that `bytes` is, without anything after it. */
const onlyElement = (bytes: Buffer, tag: number): Buffer => {
  const element = elementAt(bytes, 0);
  if (element.tag !== tag) throw new RdCleanPathSyntaxError('unexpected type');
  if (element.end !== bytes.length) {
    throw new RdCleanPathSyntaxError('trailing bytes');
  }
  return element.content;
};

/** How long the request is that starts with `bytes`, or null until enough of it came. */
export const requestLength = (bytes: Buffer): number | null => {
  if (bytes.length > 0 && bytes[0] !== tags.sequence) {
    throw new RdCleanPathSyntaxError('unexpected type');
  }
  const end = boundsAt(bytes, 0)?.end ?? null;
  if (end !== null && end > maxRequestBytes) {
    throw new RdCleanPathSyntaxError('too long');
  }
  return end;
};

/**
 * The browser's first RDP message, an X.224 connection request. What else it
 * says, such as where to connect to, is checked for its form and not used: the
 * session already names the machine.
 */
export const decodeRequest = (bytes: Buffer): { x224: Buffer } => {
  const body = onlyElement(bytes, tags.sequence);
  const fields = new Map<number, Buffer>();
  let previous = -1;
  for (let offset = 0; offset < body.length;) {
    const field = elementAt(body, offset);
    const index = field.tag - fieldTag(0);
    const type = requestFields.get(index);
    if (type === undefined || index <= previous) {
      throw new RdCleanPathSyntaxError('unexpected field');
    }
    const value = onlyElement(field.content, type);
    if (type === tags.utf8String && !isUtf8(value)) {
      throw new RdCleanPathSyntaxError('text is not UTF-8');
    }
    fields.set(index, value);
    previous = index;
    offset = field.end;
  }
  if (!fields.get(0)?.equals(versionBytes)) {
    throw new RdCleanPathSyntaxError('unknown version');
  }
  const x224 = fields.get(x224Field);
  if (!x224) throw new RdCleanPathSyntaxError('no connection request');
  return { x224 };
};

// ---- writing ----

const element = (tag: number, ...content: Buffer[]): Buffer => {
  const body = Buffer.concat(content);
  if (body.length < 0x80) {
    return Buffer.concat([Buffer.from([tag, body.length]), body]);
  }
  const length = unsigned(body.length);
  return Buffer.concat([
    Buffer.from([tag, 0x80 + length.length]),
    length,
    body,
  ]);
};

/** The number in as few bytes as it needs. */
const unsigned = (value: number): Buffer => {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32BE(value);
  return bytes.subarray(Math.min(3, Math.clz32(value) >> 3));
};

const integer = (value: number): Buffer => {
  const bytes = unsigned(value);
  // A leading one would make it negative.
  const sign = Buffer.alloc(bytes[0] >= 0x80 ? 1 : 0);
  return element(tags.integer, sign, bytes);
};

const field = (index: number, content: Buffer) =>
  element(fieldTag(index), content);

const octets = (bytes: Buffer) => element(tags.octetString, bytes);

const version = field(0, element(tags.integer, versionBytes));

export const encodeResponse = ({
  serverAddress,
  x224,
  chain,
}: {
  serverAddress: string;
  /** The guest's answer to the connection request. */
  x224: Buffer;
  /** The certificates of its TLS session in DER, its own first. */
  chain: readonly Buffer[];
}): Buffer =>
  element(
    tags.sequence,
    version,
    field(x224Field, octets(x224)),
    field(7, element(tags.sequence, ...chain.map(octets))),
    field(9, element(tags.utf8String, Buffer.from(serverAddress))),
  );

/** `x224` is the guest's answer, when that is what failed. */
export const encodeError = (
  code: RdCleanPathErrorCode,
  x224?: Buffer,
): Buffer =>
  element(
    tags.sequence,
    version,
    field(1, element(tags.sequence, field(0, integer(code)))),
    ...(x224 ? [field(x224Field, octets(x224))] : []),
  );
