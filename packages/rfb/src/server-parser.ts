import {
  encoding,
  qemuAudioOperation,
  qemuSubmessageType,
  serverMessageType,
} from "./constants";
import { RfbProtocolError } from "./errors";
import {
  parsePixelFormat,
  pixelFormatBytes,
  type PixelFormat,
} from "./messages";

export type ServerMessageType =
  | "serverInit"
  | "framebufferUpdate"
  | "setColourMapEntries"
  | "bell"
  | "serverCutText"
  | "endOfContinuousUpdates"
  | "serverFence"
  | "xvp"
  | "qemuAudio";

export interface ServerMessageEnd {
  type: ServerMessageType;
  /** The bytes of the chunk up to the end of the message. */
  end: number;
  /**
   * An update that changes no pixel, such as a new image of the pointer. A
   * server sends these whenever it likes, and QEMU answers no request with one.
   */
  isAside: boolean;
}

/** Whether a rectangle changes pixels. Those that do not have negative numbers, and one of VMware's. */
const changesPixels = (type: number) =>
  type >= 0 && type !== encoding.vmwareCursor;

/** What the walk over a message asks for next. Only `take` hands bytes over. */
type Step = { take: number } | { skip: number } | { skipPast: number };
type Walk<Result = void> = Generator<Step, Result, Buffer>;

function* take(bytes: number): Walk<Buffer> {
  return yield { take: bytes };
}
function* skip(bytes: number): Walk {
  if (bytes > 0) yield { skip: bytes };
}
function* u8(): Walk<number> {
  return (yield* take(1))[0];
}
function* u16(): Walk<number> {
  return (yield* take(2)).readUInt16BE(0);
}
function* u32(): Walk<number> {
  return (yield* take(4)).readUInt32BE(0);
}
function* sizedData(): Walk {
  yield* skip(yield* u32());
}

interface Rect {
  width: number;
  height: number;
  bytesPerPixel: number;
  /** Tight leaves out the unused byte of 24-bit colours. */
  bytesPerTightPixel: number;
}

const unsupported = (what: string) =>
  new RfbProtocolError("unsupported_encoding", `The server sent ${what}`);

function* rre({ bytesPerPixel }: Rect): Walk {
  const subrects = yield* u32();
  yield* skip(bytesPerPixel + subrects * (bytesPerPixel + 8));
}

function* hextile({ width, height, bytesPerPixel }: Rect): Walk {
  for (let top = 0; top < height; top += 16) {
    for (let left = 0; left < width; left += 16) {
      const flags = yield* u8();
      if (flags & 1) {
        const pixels = Math.min(16, width - left) * Math.min(16, height - top);
        yield* skip(pixels * bytesPerPixel);
        continue;
      }
      const colours = (flags & 2 ? 1 : 0) + (flags & 4 ? 1 : 0);
      yield* skip(colours * bytesPerPixel);
      if (!(flags & 8)) continue;
      const subrects = yield* u8();
      yield* skip(subrects * (flags & 16 ? bytesPerPixel + 2 : 2));
    }
  }
}

/** One to three bytes, seven bits in each of the first two. */
function* compactLength(): Walk<number> {
  let length = 0;
  for (const shift of [0, 7]) {
    const byte = yield* u8();
    length |= (byte & 0x7f) << shift;
    if (!(byte & 0x80)) return length;
  }
  return length | ((yield* u8()) << 14);
}

const tightFilter = { copy: 0, palette: 1, gradient: 2 } as const;
/** Shorter data is sent as it is, without a length. */
const minTightZlibBytes = 12;

function* tight({ width, height, bytesPerTightPixel }: Rect): Walk {
  const control = (yield* u8()) >> 4;
  if (control === 8) {
    yield* skip(bytesPerTightPixel);
    return;
  }
  if (control === 9 || control === 10) {
    yield* skip(yield* compactLength());
    return;
  }
  if (control > 7) throw unsupported(`Tight compression ${control}`);
  const filter = control & 4 ? yield* u8() : tightFilter.copy;
  if (filter > tightFilter.gradient)
    throw unsupported(`the Tight filter ${filter}`);
  let rowBytes = width * bytesPerTightPixel;
  if (filter === tightFilter.palette) {
    const colours = (yield* u8()) + 1;
    yield* skip(colours * bytesPerTightPixel);
    rowBytes = colours === 2 ? Math.ceil(width / 8) : width;
  }
  const bytes = rowBytes * height;
  yield* skip(bytes < minTightZlibBytes ? bytes : yield* compactLength());
}

const jpegMarker = { prefix: 0xff, startOfScan: 0xda, endOfImage: 0xd9 };
/** Markers without a length: TEM, the restarts, and the start and end of the image. */
const isBareMarker = (marker: number) =>
  marker === 1 || (marker >= 0xd0 && marker <= 0xd9);

function* jpeg(): Walk {
  let marker = 0;
  /** The next marker, when the data of a scan already ran into it. */
  let found: number | undefined;
  while (marker !== jpegMarker.endOfImage) {
    if (found === undefined && (yield* u8()) !== jpegMarker.prefix)
      throw unsupported("a malformed JPEG");
    marker = found ?? (yield* u8());
    found = undefined;
    if (isBareMarker(marker)) continue;
    yield* skip((yield* u16()) - 2);
    if (marker !== jpegMarker.startOfScan) continue;
    // Within a scan, 0xFF is data before a zero, and so are the restarts.
    do {
      yield { skipPast: jpegMarker.prefix };
      found = yield* u8();
    } while (found === 0 || (found >= 0xd0 && found <= 0xd7));
  }
}

function* vmwareCursor({ width, height }: Rect): Walk {
  const type = (yield* take(2))[0];
  if (type > 1) throw unsupported(`the VMware cursor type ${type}`);
  yield* skip(width * height * 4 * (type === 0 ? 2 : 1));
}

function* extendedDesktopSize(): Walk {
  const screens = (yield* take(4))[0];
  yield* skip(screens * 16);
}

const nothing = function* (): Walk {};

/** How each encoding is walked over. */
const rectangles: ReadonlyMap<number, (rect: Rect) => Walk> = new Map<
  number,
  (rect: Rect) => Walk
>([
  [encoding.raw, (rect) => skip(rect.width * rect.height * rect.bytesPerPixel)],
  [encoding.copyRect, () => skip(4)],
  [encoding.rre, rre],
  [encoding.hextile, hextile],
  [encoding.zlib, sizedData],
  [encoding.tight, tight],
  [encoding.tightPng, tight],
  [encoding.zrle, sizedData],
  [encoding.jpeg, jpeg],
  [
    encoding.h264,
    function* () {
      const bytes = yield* u32();
      yield* skip(4 + bytes);
    },
  ],
  [encoding.desktopSize, nothing],
  [
    encoding.cursor,
    ({ width, height, bytesPerPixel }) =>
      skip(height * (width * bytesPerPixel + Math.ceil(width / 8))),
  ],
  [encoding.vmwareCursor, vmwareCursor],
  [encoding.qemuPointerTypeChange, nothing],
  [encoding.qemuExtendedKeyEvent, nothing],
  [encoding.qemuLedState, () => skip(1)],
  [encoding.qemuAudio, nothing],
  [encoding.desktopName, sizedData],
  [encoding.extendedDesktopSize, extendedDesktopSize],
  [encoding.extendedMouseButtons, nothing],
]);

/** Stands for a count that only a LastRect rectangle ends. */
const untilLastRect = 0xffff;

/**
 * Finds where the messages of a server end, from its ServerInit on, for a relay that puts messages of
 * its own between them. It knows every encoding that noVNC asks for, decodes no
 * picture and keeps a few header bytes at most.
 *
 * It throws a `RfbProtocolError` at the first message or encoding that it does
 * not know. The place of every later message is lost then, so do not use it
 * again.
 */
export class ServerMessageParser {
  #walk: Walk<ServerMessageType> | undefined = this.#serverInit();
  #step: Step | undefined;
  #held: Buffer[] = [];
  #heldBytes = 0;
  #bytesPerPixel = 0;
  #bytesPerTightPixel = 0;
  /** What the last framebuffer update held. */
  #isAside = false;

  constructor() {
    this.#step = (this.#walk as Walk<ServerMessageType>).next().value as Step;
  }

  /** The format the client asked for. Rectangles that begin after it are read with it. */
  setPixelFormat(format: PixelFormat): void {
    const { bitsPerPixel, depth, redMax, greenMax, blueMax } = format;
    this.#bytesPerPixel = bitsPerPixel / 8;
    const isTrueColour24 =
      bitsPerPixel === 32 &&
      depth === 24 &&
      [redMax, greenMax, blueMax].every((max) => max === 255);
    this.#bytesPerTightPixel = isTrueColour24 ? 3 : this.#bytesPerPixel;
  }

  /** Whether a message has begun and not ended. */
  get isInMessage(): boolean {
    return this.#walk !== undefined;
  }

  /** The messages that end in this chunk, in order. */
  push(chunk: Buffer): ServerMessageEnd[] {
    const ends: ServerMessageEnd[] = [];
    let at = 0;
    while (at < chunk.length) {
      if (!this.#walk) {
        this.#walk = this.#message();
        this.#advance(undefined, ends, at);
        continue;
      }
      const step = this.#step as Step;
      if ("skipPast" in step) {
        const found = chunk.indexOf(step.skipPast, at);
        if (found === -1) return ends;
        at = found + 1;
        this.#advance(undefined, ends, at);
      } else if ("skip" in step) {
        const skipped = Math.min(step.skip, chunk.length - at);
        at += skipped;
        step.skip -= skipped;
        if (step.skip === 0) this.#advance(undefined, ends, at);
      } else {
        const part = chunk.subarray(at, at + step.take - this.#heldBytes);
        at += part.length;
        this.#held.push(part);
        this.#heldBytes += part.length;
        if (this.#heldBytes < step.take) return ends;
        const [first] = this.#held;
        const taken =
          this.#held.length === 1 ? first : Buffer.concat(this.#held);
        this.#held = [];
        this.#heldBytes = 0;
        this.#advance(taken, ends, at);
      }
    }
    // What is kept until the next chunk must not keep this one alive.
    this.#held = this.#held.map((part) => Buffer.from(part));
    return ends;
  }

  #advance(taken: Buffer | undefined, ends: ServerMessageEnd[], at: number) {
    const next = (this.#walk as Walk<ServerMessageType>).next(taken as Buffer);
    if (next.done) {
      this.#walk = undefined;
      this.#step = undefined;
      const type = next.value;
      const isAside = type === "framebufferUpdate" && this.#isAside;
      ends.push({ type, end: at, isAside });
    } else {
      this.#step = next.value;
    }
  }

  *#serverInit(): Walk<ServerMessageType> {
    yield* skip(4);
    this.setPixelFormat(parsePixelFormat(yield* take(pixelFormatBytes)));
    yield* sizedData();
    return "serverInit";
  }

  *#message(): Walk<ServerMessageType> {
    const type = yield* u8();
    switch (type) {
      case serverMessageType.framebufferUpdate:
        yield* this.#framebufferUpdate();
        return "framebufferUpdate";
      case serverMessageType.setColourMapEntries:
        yield* skip(3);
        yield* skip((yield* u16()) * 6);
        return "setColourMapEntries";
      case serverMessageType.bell:
        return "bell";
      case serverMessageType.serverCutText:
        yield* skip(3);
        // Negative in an extended clipboard message.
        yield* skip(Math.abs((yield* take(4)).readInt32BE(0)));
        return "serverCutText";
      case serverMessageType.endOfContinuousUpdates:
        return "endOfContinuousUpdates";
      case serverMessageType.serverFence:
        yield* skip(7);
        yield* skip(yield* u8());
        return "serverFence";
      case serverMessageType.xvp:
        yield* skip(3);
        return "xvp";
      case serverMessageType.qemu: {
        const submessage = yield* u8();
        if (submessage !== qemuSubmessageType.audio)
          throw new RfbProtocolError(
            "unknown_message_type",
            `Unknown QEMU server message ${submessage}`,
          );
        if ((yield* u16()) === qemuAudioOperation.data) yield* sizedData();
        return "qemuAudio";
      }
      default:
        throw new RfbProtocolError(
          "unknown_message_type",
          `Unknown server message type ${type}`,
        );
    }
  }

  *#framebufferUpdate(): Walk {
    yield* skip(1);
    const count = yield* u16();
    this.#isAside = count > 0;
    for (let index = 0; index < count || count === untilLastRect; index++) {
      const header = yield* take(12);
      const type = header.readInt32BE(8);
      if (type === encoding.lastRect) return;
      const walk = rectangles.get(type);
      if (!walk) throw unsupported(`the encoding ${type}`);
      if (changesPixels(type)) this.#isAside = false;
      yield* walk({
        width: header.readUInt16BE(4),
        height: header.readUInt16BE(6),
        bytesPerPixel: this.#bytesPerPixel,
        bytesPerTightPixel: this.#bytesPerTightPixel,
      });
    }
  }
}
