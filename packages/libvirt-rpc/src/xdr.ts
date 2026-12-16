// XDR (RFC 4506) codec: big-endian, four-byte aligned.

/** A value cannot be represented in the XDR type it is written as. */
export class XdrEncodeError extends Error {
  override name = "XdrEncodeError";
}

/** The input is not a valid encoding of the value being read. */
export class XdrDecodeError extends Error {
  override name = "XdrDecodeError";
}

const INT_MIN = -0x80000000;
const INT_MAX = 0x7fffffff;
const UINT_MAX = 0xffffffff;
const HYPER_MIN = -(2n ** 63n);
const HYPER_MAX = 2n ** 63n - 1n;
const UHYPER_MAX = 2n ** 64n - 1n;

const paddingOf = (length: number): number => (4 - (length % 4)) % 4;

const requireMaximum = (length: number, max: number, type: string): void => {
  if (length > max) {
    throw new XdrEncodeError(`XDR ${type} of ${length} exceeds maximum ${max}`);
  }
};

const requireInteger = (
  value: number,
  min: number,
  max: number,
  type: string,
): void => {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new XdrEncodeError(`${value} is not a valid XDR ${type}`);
  }
};

const requireBigInt = (
  value: bigint,
  min: bigint,
  max: bigint,
  type: string,
): void => {
  if (typeof value !== "bigint" || value < min || value > max) {
    throw new XdrEncodeError(`${value} is not a valid XDR ${type}`);
  }
};

export class XdrWriter {
  private buffer = Buffer.alloc(64);
  private position = 0;

  int(value: number): void {
    requireInteger(value, INT_MIN, INT_MAX, "int");
    const offset = this.claim(4);
    this.buffer.writeInt32BE(value, offset);
  }

  uint(value: number): void {
    requireInteger(value, 0, UINT_MAX, "unsigned int");
    const offset = this.claim(4);
    this.buffer.writeUInt32BE(value, offset);
  }

  hyper(value: bigint): void {
    requireBigInt(value, HYPER_MIN, HYPER_MAX, "hyper");
    const offset = this.claim(8);
    this.buffer.writeBigInt64BE(value, offset);
  }

  uhyper(value: bigint): void {
    requireBigInt(value, 0n, UHYPER_MAX, "unsigned hyper");
    const offset = this.claim(8);
    this.buffer.writeBigUInt64BE(value, offset);
  }

  float(value: number): void {
    const offset = this.claim(4);
    this.buffer.writeFloatBE(value, offset);
  }

  double(value: number): void {
    const offset = this.claim(8);
    this.buffer.writeDoubleBE(value, offset);
  }

  bool(value: boolean): void {
    this.int(value ? 1 : 0);
  }

  fixedOpaque(value: Uint8Array, length: number): void {
    if (value.length !== length) {
      throw new XdrEncodeError(
        `XDR fixed opaque needs ${length} bytes, got ${value.length}`,
      );
    }
    const offset = this.claim(length);
    this.buffer.set(value, offset);
    const padding = paddingOf(length);
    const paddingOffset = this.claim(padding);
    this.buffer.fill(0, paddingOffset, paddingOffset + padding);
  }

  opaque(value: Uint8Array, max: number): void {
    requireMaximum(value.length, max, "opaque length");
    this.uint(value.length);
    this.fixedOpaque(value, value.length);
  }

  /** Writes UTF-8 text; `max` counts bytes, as XDR does. */
  string(value: string, max: number): void {
    this.opaque(Buffer.from(value, "utf8"), max);
  }

  arrayLength(length: number, max: number): void {
    requireMaximum(length, max, "array length");
    this.uint(length);
  }

  bytes(): Buffer {
    return this.buffer.subarray(0, this.position);
  }

  /** Grows the buffer for `length` more bytes and returns their offset. */
  private claim(length: number): number {
    const offset = this.position;
    const needed = offset + length;
    if (needed > this.buffer.length) {
      let size = this.buffer.length * 2;
      while (size < needed) size *= 2;
      const next = Buffer.alloc(size);
      this.buffer.copy(next, 0, 0, this.position);
      this.buffer = next;
    }
    this.position = needed;
    return offset;
  }
}

export class XdrReader {
  private readonly buffer: Buffer;
  private position = 0;

  constructor(input: Uint8Array) {
    this.buffer = Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  }

  int(): number {
    return this.buffer.readInt32BE(this.take(4));
  }

  uint(): number {
    return this.buffer.readUInt32BE(this.take(4));
  }

  hyper(): bigint {
    return this.buffer.readBigInt64BE(this.take(8));
  }

  uhyper(): bigint {
    return this.buffer.readBigUInt64BE(this.take(8));
  }

  float(): number {
    return this.buffer.readFloatBE(this.take(4));
  }

  double(): number {
    return this.buffer.readDoubleBE(this.take(8));
  }

  bool(): boolean {
    const value = this.int();
    if (value !== 0 && value !== 1) {
      throw new XdrDecodeError(`${value} is not a valid XDR bool`);
    }
    return value === 1;
  }

  /** Returns a copy, so it stays valid when the input buffer is reused. */
  fixedOpaque(length: number): Buffer {
    const offset = this.take(length);
    const value = Buffer.from(this.buffer.subarray(offset, offset + length));
    this.skipPadding(length);
    return value;
  }

  opaque(max: number): Buffer {
    return this.fixedOpaque(this.length(max, "opaque length"));
  }

  string(max: number): string {
    const length = this.length(max, "string length");
    const offset = this.take(length);
    const value = this.buffer.toString("utf8", offset, offset + length);
    this.skipPadding(length);
    return value;
  }

  /** Reads an element count; every XDR element takes at least four bytes. */
  arrayLength(max: number): number {
    const length = this.length(max, "array length");
    if (length * 4 > this.remaining()) {
      throw new XdrDecodeError(
        `XDR array of ${length} elements cannot fit in ${this.remaining()} remaining bytes`,
      );
    }
    return length;
  }

  /** Throws unless every input byte has been read. */
  done(): void {
    const trailing = this.buffer.length - this.position;
    if (trailing !== 0) {
      throw new XdrDecodeError(`${trailing} trailing bytes after XDR value`);
    }
  }

  private remaining(): number {
    return this.buffer.length - this.position;
  }

  private length(max: number, type: string): number {
    const length = this.uint();
    if (length > max) {
      throw new XdrDecodeError(`XDR ${type} ${length} exceeds maximum ${max}`);
    }
    if (length > this.remaining()) {
      throw new XdrDecodeError(
        `XDR ${type} ${length} exceeds the ${this.remaining()} remaining bytes`,
      );
    }
    return length;
  }

  private skipPadding(length: number): void {
    const padding = paddingOf(length);
    const offset = this.take(padding);
    for (let index = offset; index < offset + padding; index += 1) {
      if (this.buffer[index] !== 0) {
        throw new XdrDecodeError(`non-zero XDR padding at offset ${index}`);
      }
    }
  }

  /** Consumes `length` bytes and returns their offset. */
  private take(length: number): number {
    if (length > this.remaining()) {
      throw new XdrDecodeError(
        `XDR input truncated: needed ${length} bytes at offset ${this.position}, ${this.remaining()} left`,
      );
    }
    const offset = this.position;
    this.position += length;
    return offset;
  }
}
