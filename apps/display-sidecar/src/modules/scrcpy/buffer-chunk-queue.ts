export class BufferChunkQueue {
  private readonly chunks: Buffer[] = [];
  private available = 0;

  push(chunk: Buffer): void {
    if (chunk.length === 0) return;
    this.chunks.push(chunk);
    this.available += chunk.length;
  }

  // Both stream parsers wait for a complete field before consuming any of it.
  take(bytes: number): Buffer | null {
    if (bytes > this.available) return null;
    if (bytes === 0) return Buffer.alloc(0);

    const head = this.chunks[0]!;
    const value =
      bytes <= head.length
        ? head.subarray(0, bytes)
        : Buffer.concat(this.chunks, bytes);
    this.available -= bytes;
    if (this.available === 0) {
      this.chunks.length = 0;
      return value;
    }

    let consumed = 0;
    let remaining = bytes;
    while (remaining >= this.chunks[consumed]!.length) {
      remaining -= this.chunks[consumed]!.length;
      consumed++;
    }
    if (consumed > 0) this.chunks.splice(0, consumed);
    if (remaining > 0) this.chunks[0] = this.chunks[0]!.subarray(remaining);
    return value;
  }

  clear(): void {
    this.chunks.length = 0;
    this.available = 0;
  }
}
