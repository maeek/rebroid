const headerBytes = 8;
export const maxOutputBytes = 16 * 1024;

/** The newest bytes of one stream. The older ones are dropped as they come in. */
class NewestBytes {
  private readonly chunks: Buffer[] = [];
  private size = 0;
  dropped = false;

  push(chunk: Buffer) {
    // A copy, so that the chunk it came from can be released.
    const part = Buffer.from(chunk.subarray(-maxOutputBytes));
    this.chunks.push(part);
    this.size += part.length;
    if (part.length < chunk.length || this.size > maxOutputBytes)
      this.dropped = true;
    while (this.size - this.chunks[0].length >= maxOutputBytes)
      this.size -= this.chunks.shift()!.length;
  }

  /** The text, or null when the bytes are not text. */
  text(): string | null {
    let bytes = Buffer.concat(this.chunks).subarray(-maxOutputBytes);
    if (this.dropped) {
      // The cut can go through a character of up to four bytes.
      let start = 0;
      while (start < 3 && (bytes[start] & 0xc0) === 0x80) start += 1;
      bytes = bytes.subarray(start);
    }
    if (bytes.includes(0)) return null;
    try {
      return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
        bytes,
      );
    } catch {
      return null;
    }
  }
}

/**
 * Splits what the engine sends about a command into its two outputs and keeps
 * the newest part of each. It never holds more than that, however much comes.
 */
export class CommandOutput {
  private readonly stdout = new NewestBytes();
  private readonly stderr = new NewestBytes();
  private header = Buffer.alloc(0);
  private target = this.stdout;
  private remaining = 0;

  push(chunk: Buffer) {
    let rest = chunk;
    while (rest.length) {
      if (this.remaining === 0) {
        const missing = headerBytes - this.header.length;
        this.header = Buffer.concat([this.header, rest.subarray(0, missing)]);
        rest = rest.subarray(missing);
        if (this.header.length < headerBytes) return;
        this.target = this.header[0] === 2 ? this.stderr : this.stdout;
        this.remaining = this.header.readUInt32BE(4);
        this.header = Buffer.alloc(0);
        continue;
      }
      const part = rest.subarray(0, this.remaining);
      this.target.push(part);
      this.remaining -= part.length;
      rest = rest.subarray(part.length);
    }
  }

  result() {
    const stdout = this.stdout.text();
    const stderr = this.stderr.text();
    const isText = stdout !== null && stderr !== null;
    return {
      stdout: isText ? stdout : '',
      stderr: isText ? stderr : '',
      outputTruncated: this.stdout.dropped || this.stderr.dropped,
      outputIsText: isText,
    };
  }
}
