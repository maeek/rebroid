import type { Duplex } from 'node:stream';
import { readExact } from '@rebroid/rfb';

/** One rectangle of a FramebufferUpdate. `payload` is what follows the 12-byte header, length prefix included. */
export interface ProbeRect {
  x: number;
  y: number;
  width: number;
  height: number;
  encoding: number;
  payload: Buffer;
}

export type ProbeMessage =
  | { type: 'update'; rects: ProbeRect[]; raw: Buffer }
  | { type: 'cutText'; raw: Buffer; extendedFlags: number | null }
  | { type: 'bell'; raw: Buffer };

const ENCODING_RAW = 0;
const ENCODING_ZLIB = 6;
const ENCODING_ZRLE = 16;
const ENCODING_DESKTOP_SIZE = -223;
const ENCODING_EXTENDED_DESKTOP_SIZE = -308;
const ENCODING_QEMU_KEY = -258;

/**
 * A reader of server messages for the harness tests. It frames what QEMU sends
 * (Raw, Zlib, ZRLE, DesktopSize, ExtendedDesktopSize, ServerCutText) without
 * decoding pixels, and keeps every message's exact bytes for fixtures. The
 * stream must already be past the handshake.
 */
export class RfbProbe {
  constructor(
    private readonly stream: Duplex,
    private readonly bytesPerPixel: number,
  ) {}

  write(bytes: Buffer): void {
    this.stream.write(bytes);
  }

  /** The next server message, or a rejection after `timeoutMs`. */
  async next(timeoutMs = 20_000): Promise<ProbeMessage> {
    const signal = AbortSignal.timeout(timeoutMs);
    const read = (length: number) => readExact(this.stream, length, signal);
    const head = await read(1);
    switch (head[0]) {
      case 0:
        return this.readUpdate(head, read);
      case 2:
        return { type: 'bell', raw: head };
      case 3:
        return this.readCutText(head, read);
      default:
        throw new Error(`Unexpected server message type ${head[0]}.`);
    }
  }

  /** Reads messages until `accept` returns something, up to `timeoutMs` in all. */
  async until<T>(
    accept: (message: ProbeMessage) => T | undefined,
    timeoutMs = 30_000,
  ): Promise<T> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const left = deadline - Date.now();
      if (left <= 0) throw new Error('Timed out waiting for a server message.');
      const found = accept(await this.next(left));
      if (found !== undefined) return found;
    }
  }

  private async readUpdate(
    head: Buffer,
    read: (length: number) => Promise<Buffer>,
  ): Promise<ProbeMessage> {
    const header = await read(3);
    const count = header.readUInt16BE(1);
    const parts = [head, header];
    const rects: ProbeRect[] = [];
    for (let index = 0; index < count; index += 1) {
      const rectHeader = await read(12);
      const encoding = rectHeader.readInt32BE(8);
      const width = rectHeader.readUInt16BE(4);
      const height = rectHeader.readUInt16BE(6);
      const payload = await this.readPayload(encoding, width, height, read);
      parts.push(rectHeader, payload);
      rects.push({
        x: rectHeader.readUInt16BE(0),
        y: rectHeader.readUInt16BE(2),
        width,
        height,
        encoding,
        payload,
      });
    }
    return { type: 'update', rects, raw: Buffer.concat(parts) };
  }

  private async readPayload(
    encoding: number,
    width: number,
    height: number,
    read: (length: number) => Promise<Buffer>,
  ): Promise<Buffer> {
    switch (encoding) {
      case ENCODING_RAW:
        return read(width * height * this.bytesPerPixel);
      case ENCODING_ZLIB:
      case ENCODING_ZRLE: {
        const length = await read(4);
        return Buffer.concat([length, await read(length.readUInt32BE(0))]);
      }
      case ENCODING_EXTENDED_DESKTOP_SIZE: {
        const screens = await read(4);
        return Buffer.concat([screens, await read(screens[0] * 16)]);
      }
      case ENCODING_DESKTOP_SIZE:
      case ENCODING_QEMU_KEY:
        return Buffer.alloc(0);
      default:
        throw new Error(`Unexpected rectangle encoding ${encoding}.`);
    }
  }

  private async readCutText(
    head: Buffer,
    read: (length: number) => Promise<Buffer>,
  ): Promise<ProbeMessage> {
    const header = await read(7);
    const length = header.readInt32BE(3);
    const body = await read(Math.abs(length));
    const extendedFlags =
      length < 0 && body.length >= 4 ? body.readUInt32BE(0) : null;
    return {
      type: 'cutText',
      raw: Buffer.concat([head, header, body]),
      extendedFlags,
    };
  }
}
