// Minimal XDR (RFC 4506) codec. Big-endian, 4-byte aligned.

export class XdrError extends Error {}

export class XdrWriter {
  private buf: Buffer;
  private pos = 0;

  constructor(initial = 256) {
    this.buf = Buffer.allocUnsafe(initial);
  }

  private ensure(n: number): void {
    if (this.pos + n <= this.buf.length) return;
    let size = this.buf.length * 2;
    while (size < this.pos + n) size *= 2;
    const next = Buffer.allocUnsafe(size);
    this.buf.copy(next, 0, 0, this.pos);
    this.buf = next;
  }

  int(v: number): void {
    this.ensure(4);
    this.buf.writeInt32BE(v, this.pos);
    this.pos += 4;
  }

  uint(v: number): void {
    this.ensure(4);
    this.buf.writeUInt32BE(v >>> 0, this.pos);
    this.pos += 4;
  }

  hyper(v: bigint): void {
    this.ensure(8);
    this.buf.writeBigInt64BE(v, this.pos);
    this.pos += 8;
  }

  uhyper(v: bigint): void {
    this.ensure(8);
    this.buf.writeBigUInt64BE(v, this.pos);
    this.pos += 8;
  }

  double(v: number): void {
    this.ensure(8);
    this.buf.writeDoubleBE(v, this.pos);
    this.pos += 8;
  }

  float(v: number): void {
    this.ensure(4);
    this.buf.writeFloatBE(v, this.pos);
    this.pos += 4;
  }

  bool(v: boolean): void {
    this.int(v ? 1 : 0);
  }

  private pad(len: number): void {
    const p = (4 - (len % 4)) % 4;
    this.ensure(p);
    this.buf.fill(0, this.pos, this.pos + p);
    this.pos += p;
  }

  fixedOpaque(v: Uint8Array, len: number): void {
    if (v.length !== len) throw new XdrError(`fixed opaque needs ${len} bytes, got ${v.length}`);
    this.ensure(len);
    this.buf.set(v, this.pos);
    this.pos += len;
    this.pad(len);
  }

  opaque(v: Uint8Array, max: number): void {
    if (v.length > max) throw new XdrError(`opaque longer than ${max}`);
    this.uint(v.length);
    this.ensure(v.length);
    this.buf.set(v, this.pos);
    this.pos += v.length;
    this.pad(v.length);
  }

  string(v: string, max: number): void {
    const bytes = Buffer.from(v, 'utf8');
    if (bytes.length > max) throw new XdrError(`string longer than ${max}`);
    this.opaque(bytes, max);
  }

  bytes(): Buffer {
    return this.buf.subarray(0, this.pos);
  }
}

export class XdrReader {
  private pos = 0;
  private readonly buf: Buffer;

  constructor(buf: Buffer) {
    this.buf = buf;
  }

  private need(n: number): void {
    if (this.pos + n > this.buf.length) throw new XdrError('XDR buffer underrun');
  }

  int(): number {
    this.need(4);
    const v = this.buf.readInt32BE(this.pos);
    this.pos += 4;
    return v;
  }

  uint(): number {
    this.need(4);
    const v = this.buf.readUInt32BE(this.pos);
    this.pos += 4;
    return v;
  }

  hyper(): bigint {
    this.need(8);
    const v = this.buf.readBigInt64BE(this.pos);
    this.pos += 8;
    return v;
  }

  uhyper(): bigint {
    this.need(8);
    const v = this.buf.readBigUInt64BE(this.pos);
    this.pos += 8;
    return v;
  }

  double(): number {
    this.need(8);
    const v = this.buf.readDoubleBE(this.pos);
    this.pos += 8;
    return v;
  }

  float(): number {
    this.need(4);
    const v = this.buf.readFloatBE(this.pos);
    this.pos += 4;
    return v;
  }

  bool(): boolean {
    const v = this.int();
    if (v !== 0 && v !== 1) throw new XdrError(`invalid XDR bool ${v}`);
    return v === 1;
  }

  private skipPad(len: number): void {
    const p = (4 - (len % 4)) % 4;
    this.need(p);
    this.pos += p;
  }

  fixedOpaque(len: number): Uint8Array {
    this.need(len);
    const v = Uint8Array.prototype.slice.call(this.buf, this.pos, this.pos + len);
    this.pos += len;
    this.skipPad(len);
    return v;
  }

  opaque(max: number): Uint8Array {
    const len = this.uint();
    if (len > max) throw new XdrError(`opaque length ${len} exceeds ${max}`);
    return this.fixedOpaque(len);
  }

  string(max: number): string {
    const len = this.uint();
    if (len > max) throw new XdrError(`string length ${len} exceeds ${max}`);
    this.need(len);
    const v = this.buf.toString('utf8', this.pos, this.pos + len);
    this.pos += len;
    this.skipPad(len);
    return v;
  }

  arrayLength(max: number): number {
    const len = this.uint();
    if (len > max) throw new XdrError(`array length ${len} exceeds ${max}`);
    return len;
  }

  done(): void {
    if (this.pos !== this.buf.length) {
      throw new XdrError(`${this.buf.length - this.pos} trailing bytes after XDR value`);
    }
  }
}
