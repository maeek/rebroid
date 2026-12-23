import type { Duplex } from "node:stream";
import { ByteReader } from "./byte-reader";
import {
  clipboardWireBytes,
  encodeClipboardCaps,
  encodeClipboardNotify,
  encodeClipboardProvide,
  encodeClipboardRequest,
  parseExtendedClipboard,
  type ExtendedClipboardMessage,
} from "./clipboard";
import {
  clipboardFlag,
  desktopSizeReason,
  desktopSizeStatus,
  encoding,
  serverMessageType,
} from "./constants";
import {
  RfbProtocolError,
  RfbStreamClosedError,
  RfbTimeoutError,
  RfbUnknownKeyError,
  RfbUnsupportedError,
} from "./errors";
import { Framebuffer, defaultMaxFramebufferPixels } from "./framebuffer";
import {
  upstreamHandshake,
  upstreamInitHandshake,
  type ServerInitResult,
} from "./handshake";
import { PersistentInflater } from "./inflater";
import { keysymForCode, qemuKeycode } from "./key-codes";

const shiftCodes = new Set(["ShiftLeft", "ShiftRight"]);
import {
  encodeFramebufferUpdateRequest,
  encodeKeyEvent,
  encodePointerEvent,
  encodeQemuExtendedKeyEvent,
  encodeSetDesktopSize,
  encodeSetEncodings,
  encodeSetPixelFormat,
  parseScreen,
  type PixelFormat,
  type ScreenRect,
} from "./messages";
import { encodePng } from "./png";
import { decodeZrle, maxZrleInflatedBytes } from "./zrle";

/** The pixel format the client requests: 32 bits, depth 24, little-endian, red in bits 16 to 23. */
export const clientPixelFormat: PixelFormat = {
  bitsPerPixel: 32,
  depth: 24,
  bigEndian: false,
  trueColour: true,
  redMax: 255,
  greenMax: 255,
  blueMax: 255,
  redShift: 16,
  greenShift: 8,
  blueShift: 0,
};

const defaultPixelEncodings: readonly number[] = [
  encoding.zrle,
  encoding.zlib,
  encoding.copyRect,
  encoding.raw,
];

const pseudoEncodings: readonly number[] = [
  encoding.qemuPointerTypeChange,
  encoding.desktopSize,
  encoding.extendedDesktopSize,
  encoding.qemuExtendedKeyEvent,
  encoding.extendedClipboard,
];

export interface RfbClientOptions {
  /** Needed only when the server demands VNC Authentication. */
  password?: string;
  /**
   * The stream already passed the security phase (`upstreamSecurityHandshake`):
   * `connect` sends ClientInit and reads ServerInit only, and `password` is ignored.
   */
  securityDone?: boolean;
  /** Aborts the connection attempt, and later closes the client. */
  signal?: AbortSignal;
  /** Handshake plus the first framebuffer update. Default 10000 ms. */
  connectTimeoutMs?: number;
  /** Encodings to offer, most preferred first, before the pseudo-encodings. Default ZRLE, Zlib, CopyRect, Raw. */
  pixelEncodings?: readonly number[];
  /** Framebuffer size cap in pixels. Default 8192 x 4096. */
  maxFramebufferPixels?: number;
  /** The most compressed bytes of one Zlib or ZRLE rectangle. Default 32 MiB. */
  maxCompressedRectangleBytes?: number;
  /** The most clipboard bytes taken from the server, compressed or not. Default 1 MiB. */
  maxClipboardBytes?: number;
  /** Default deadline of `setDesktopSize`, `readText` and `writeText`. Default 5000 ms. */
  operationTimeoutMs?: number;
  /**
   * The least time between two incremental update requests, so a busy screen is
   * decoded at most this often. Default 0: ask again as soon as one update is read.
   */
  minUpdateIntervalMs?: number;
}

export interface SetDesktopSizeOptions {
  /** How long to wait for the server's answer, then, on status 4, for the new size. */
  timeoutMs?: number;
}

export interface SetDesktopSizeResult {
  /** An ExtendedDesktopSize status: 0 ok, 1 prohibited, 2 out of resources, 3 invalid layout, 4 forwarded. */
  status: number;
  /** The framebuffer size when the call resolved. */
  width: number;
  height: number;
  /** The framebuffer is now exactly the requested size. False for status 1 to 3, and for status 4 when no matching size arrived in time. */
  applied: boolean;
}

export interface SettledOptions {
  /** No framebuffer update for this long, while one is asked for, counts as settled. Default 250 ms. */
  quietMs?: number;
  /** Give up after this long. Default 5000 ms. */
  timeoutMs?: number;
}

export interface ClipboardOptions {
  timeoutMs?: number;
}

interface Waiter {
  predicate: () => boolean;
  resolve: () => void;
  reject: (error: Error) => void;
}

const maxRectangleDimension = 0xffff;

const requireInteger = (name: string, value: number, max: number) => {
  if (!Number.isInteger(value) || value < 0 || value > max) {
    throw new RangeError(`${name} must be an integer from 0 to ${max}`);
  }
};

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
  encoding: number;
}

/**
 * An RFB client for automation: it keeps a framebuffer current, takes
 * screenshots, sends keys and pointer events, resizes the desktop and moves
 * clipboard text, over any Duplex (a socket to QEMU's VNC server).
 */
export class RfbClient {
  readonly #stream: Duplex;
  readonly #reader: ByteReader;
  readonly #framebuffer: Framebuffer;
  readonly #zlib = new PersistentInflater();
  readonly #zrle = new PersistentInflater();
  readonly #waiters = new Set<Waiter>();
  readonly #timeoutMs: number;
  readonly #minUpdateIntervalMs: number;
  #lastRequest = 0;
  #requestTimer: NodeJS.Timeout | undefined;
  readonly #maxCompressedBytes: number;
  readonly #maxClipboardBytes: number;
  readonly #serverName: string;
  readonly closed: Promise<Error | undefined>;
  #resolveClosed!: (reason: Error | undefined) => void;
  #closedWith: Error | undefined;
  #isClosed = false;
  #screens: ScreenRect[] = [];
  #lastUpdate = performance.now();
  #updates = 0;
  /** Updates that carried more than what QEMU says about its keyboard and pointer. */
  #contentUpdates = 0;
  #qemuKeyEvents = false;
  #absolutePointer: boolean | undefined;
  #clipboardOffers = 0;
  /** The Shift keys this client holds down. */
  readonly #shiftsHeld = new Set<string>();
  #sizeEvents = 0;
  #resizeStatus: number | undefined;
  #clipboardCaps: { text: boolean; textMaxBytes: number } | undefined;
  #capsSent = false;
  #providedSeq = 0;
  #providedText: string | undefined;
  #requestedSeq = 0;
  #offeredText: string | undefined;
  #resizeChain: Promise<unknown> = Promise.resolve();
  #needFullRefresh = false;

  private constructor(
    stream: Duplex,
    handshake: ServerInitResult,
    options: RfbClientOptions,
  ) {
    this.#stream = stream;
    this.#reader = new ByteReader(stream, options.signal);
    this.#framebuffer = new Framebuffer(
      options.maxFramebufferPixels ?? defaultMaxFramebufferPixels,
    );
    this.#timeoutMs = options.operationTimeoutMs ?? 5000;
    this.#minUpdateIntervalMs = Math.max(0, options.minUpdateIntervalMs ?? 0);
    this.#maxCompressedBytes =
      options.maxCompressedRectangleBytes ?? 32 * 1024 * 1024;
    this.#maxClipboardBytes = options.maxClipboardBytes ?? 1024 * 1024;
    this.#serverName = handshake.serverInit.name;
    this.#framebuffer.resize(
      handshake.serverInit.width,
      handshake.serverInit.height,
    );
    this.closed = new Promise((resolve) => {
      this.#resolveClosed = resolve;
    });
    stream.on("error", () => undefined);
    // A close nobody asked for: the peer hung up.
    stream.on("close", () => this.#finish(new RfbStreamClosedError()));
  }

  /**
   * Connects over `stream`: the upstream handshake with the shared flag set
   * (QEMU's VNC server drops an exclusive client), then the pixel format,
   * encodings and a first full update request. Resolves once the first update
   * other than what QEMU says about its keyboard and pointer is in, so an
   * ExtendedDesktopSize announcement has arrived by then.
   */
  static async connect(
    stream: Duplex,
    options: RfbClientOptions = {},
  ): Promise<RfbClient> {
    const timeoutMs = options.connectTimeoutMs ?? 10_000;
    const deadline = AbortSignal.timeout(timeoutMs);
    const signal = options.signal
      ? AbortSignal.any([options.signal, deadline])
      : deadline;
    try {
      const handshake = options.securityDone
        ? await upstreamInitHandshake(stream, { shared: true, signal })
        : await upstreamHandshake(stream, {
            shared: true,
            password: options.password,
            signal,
          });
      const client = new RfbClient(stream, handshake, options);
      client.#start(options.pixelEncodings);
      try {
        await client.#waitUntil(
          "The first framebuffer update",
          timeoutMs,
          () => client.#contentUpdates > 0,
        );
      } catch (error) {
        client.close();
        throw error;
      }
      return client;
    } catch (error) {
      stream.destroy();
      if (deadline.aborted && !options.signal?.aborted) {
        throw new RfbTimeoutError("Connecting", timeoutMs);
      }
      throw error;
    }
  }

  get width(): number {
    return this.#framebuffer.width;
  }

  get height(): number {
    return this.#framebuffer.height;
  }

  /** The desktop name the server announced. */
  get name(): string {
    return this.#serverName;
  }

  /** The server acknowledged QEMU Extended Key Events; otherwise keys go out as plain keysyms. */
  get qemuKeyEvents(): boolean {
    return this.#qemuKeyEvents;
  }

  /** The server announced ExtendedDesktopSize, so `setDesktopSize` can be answered. */
  get extendedDesktopSize(): boolean {
    return this.#screens.length > 0;
  }

  /** A copy of the current framebuffer: RGB, three bytes per pixel, row after row. */
  snapshot(): { width: number; height: number; rgb: Buffer } {
    this.#assertOpen();
    return {
      width: this.#framebuffer.width,
      height: this.#framebuffer.height,
      rgb: Buffer.from(this.#framebuffer.data),
    };
  }

  /** The current framebuffer as a PNG. */
  async screenshot(): Promise<Buffer> {
    this.#assertOpen();
    // Encoding awaits compression, and updates may land meanwhile: encode a copy.
    return encodePng(
      this.#framebuffer.width,
      this.#framebuffer.height,
      Buffer.from(this.#framebuffer.data),
    );
  }

  /**
   * Whether QEMU takes pointer positions as places on the screen now. It takes
   * them as movements while the guest reads a mouse, also when the machine has
   * a tablet that no driver of the guest uses yet. Undefined for a server that
   * does not say.
   */
  get absolutePointer(): boolean | undefined {
    return this.#absolutePointer;
  }

  /** Waits while QEMU takes pointer positions as movements. False at the deadline. */
  pointerPlaceable(timeoutMs: number): Promise<boolean> {
    return this.#happens(
      "An absolute pointer",
      timeoutMs,
      () => this.#absolutePointer !== false,
    );
  }

  /** How often the server offered or sent clipboard text so far. */
  get clipboardOffers(): number {
    return this.#clipboardOffers;
  }

  /** Resolves true once the server offers clipboard text after the `since`th offer, false at the deadline. */
  clipboardOfferedSince(since: number, timeoutMs: number): Promise<boolean> {
    return this.#happens(
      "A clipboard offer",
      timeoutMs,
      () => this.#clipboardOffers > since,
    );
  }

  /** How many framebuffer updates have arrived so far. */
  get updateCount(): number {
    return this.#updates;
  }

  /** Resolves true once an update arrives after the `since`th, false at the deadline. */
  updatedSince(
    since: number,
    options: { timeoutMs?: number } = {},
  ): Promise<boolean> {
    return this.#happens(
      "A framebuffer update",
      options.timeoutMs ?? 5000,
      () => this.#updates > since,
    );
  }

  async #happens(
    what: string,
    timeoutMs: number,
    predicate: () => boolean,
  ): Promise<boolean> {
    try {
      await this.#waitUntil(what, timeoutMs, predicate);
      return true;
    } catch (error) {
      if (error instanceof RfbTimeoutError) return false;
      throw error;
    }
  }

  /**
   * Resolves true once the server had an update request for `quietMs` and sent
   * nothing, or false when `timeoutMs` passed first (the screen keeps changing).
   */
  settled(options: SettledOptions = {}): Promise<boolean> {
    const quietMs = options.quietMs ?? 250;
    const timeoutMs = options.timeoutMs ?? 5000;
    this.#assertOpen();
    return new Promise((resolve, reject) => {
      let timer: NodeJS.Timeout | undefined;
      const deadline = performance.now() + timeoutMs;
      const waiter: Waiter = {
        predicate: () => false,
        resolve: () => undefined,
        reject: (error) => {
          clearTimeout(timer);
          this.#waiters.delete(waiter);
          reject(error);
        },
      };
      this.#waiters.add(waiter);
      const check = () => {
        const now = performance.now();
        const quietFor = this.#quietFor(now);
        if (quietFor >= quietMs || now >= deadline) {
          this.#waiters.delete(waiter);
          resolve(quietFor >= quietMs);
          return;
        }
        timer = setTimeout(
          check,
          Math.max(1, Math.min(quietMs - quietFor, deadline - now)),
        );
      };
      check();
    });
  }

  /** While a request is held back the server cannot report a change, so that time is not quiet. */
  #quietFor(now: number): number {
    if (this.#requestTimer) return 0;
    return now - Math.max(this.#lastUpdate, this.#lastRequest);
  }

  /**
   * A key press or release. `code` is a KeyboardEvent.code; the optional
   * keysym overrides the built-in US one. While this client holds Shift, a
   * letter key carries its uppercase keysym: QEMU's lock-key sync reads a
   * lowercase letter with Shift down as Caps Lock on and toggles it.
   */
  keyEvent(code: string, down: boolean, keysym?: number): void {
    this.#assertOpen();
    if (shiftCodes.has(code)) {
      if (down) this.#shiftsHeld.add(code);
      else this.#shiftsHeld.delete(code);
    }
    const keycode = qemuKeycode(code);
    const symbol = keysym ?? this.#builtInKeysym(code);
    if (this.#qemuKeyEvents && keycode !== undefined) {
      this.#send(encodeQemuExtendedKeyEvent(down, symbol ?? 0, keycode));
      return;
    }
    if (symbol === undefined) throw new RfbUnknownKeyError(code);
    this.#send(encodeKeyEvent(down, symbol));
  }

  #builtInKeysym(code: string): number | undefined {
    const symbol = keysymForCode(code);
    if (
      this.#shiftsHeld.size > 0 &&
      /^Key[A-Z]$/.test(code) &&
      symbol !== undefined
    ) {
      return symbol - 0x20;
    }
    return symbol;
  }

  /** A pointer position with the button mask (bit 0 left, 1 middle, 2 right, 3 and 4 wheel). */
  pointer(x: number, y: number, buttons: number): void {
    this.#assertOpen();
    requireInteger("x", x, maxRectangleDimension);
    requireInteger("y", y, maxRectangleDimension);
    requireInteger("buttons", buttons, 0xff);
    this.#send(encodePointerEvent(buttons, x, y));
  }

  /**
   * Asks the server for a new desktop size and resolves with its answer.
   * Status 4 means the request was forwarded (QEMU hands it to the guest);
   * the call then waits for the size to change. Calls run one at a time.
   */
  setDesktopSize(
    width: number,
    height: number,
    options: SetDesktopSizeOptions = {},
  ): Promise<SetDesktopSizeResult> {
    if (!Number.isInteger(width) || width < 1 || width > 0xffff) {
      throw new RangeError("width must be an integer from 1 to 65535");
    }
    if (!Number.isInteger(height) || height < 1 || height > 0xffff) {
      throw new RangeError("height must be an integer from 1 to 65535");
    }
    const run = this.#resizeChain.then(() =>
      this.#setDesktopSize(width, height, options.timeoutMs ?? this.#timeoutMs),
    );
    this.#resizeChain = run.catch(() => undefined);
    return run;
  }

  /** Reads the guest clipboard as text. Needs the extended clipboard, else RfbUnsupportedError. */
  async readText(options: ClipboardOptions = {}): Promise<string> {
    const timeoutMs = options.timeoutMs ?? this.#timeoutMs;
    await this.#awaitClipboardCaps(timeoutMs);
    const before = this.#providedSeq;
    this.#send(encodeClipboardRequest());
    await this.#waitUntil(
      "Reading the clipboard",
      timeoutMs,
      () => this.#providedSeq > before,
    );
    return this.#providedText ?? "";
  }

  /** Puts text on the guest clipboard. Needs the extended clipboard, else RfbUnsupportedError. */
  async writeText(text: string, options: ClipboardOptions = {}): Promise<void> {
    const timeoutMs = options.timeoutMs ?? this.#timeoutMs;
    await this.#awaitClipboardCaps(timeoutMs);
    const caps = this.#clipboardCaps;
    if (caps && caps.textMaxBytes >= clipboardWireBytes(text)) {
      this.#send(encodeClipboardProvide(text));
      return;
    }
    // Over the server's unsolicited limit: announce, and provide when asked.
    const before = this.#requestedSeq;
    this.#offeredText = text;
    this.#send(encodeClipboardNotify());
    await this.#waitUntil(
      "Writing the clipboard",
      timeoutMs,
      () => this.#requestedSeq > before,
    );
  }

  /** Closes the connection and fails pending calls. Safe to call more than once. */
  close(): Promise<void> {
    this.#finish(undefined);
    this.#stream.destroy();
    return this.closed.then(() => undefined);
  }

  // Setup

  #start(pixelEncodings: readonly number[] | undefined) {
    const pixels = pixelEncodings ?? defaultPixelEncodings;
    this.#send(encodeSetPixelFormat(clientPixelFormat));
    this.#send(encodeSetEncodings([...pixels, ...pseudoEncodings]));
    this.#requestUpdate(false);
    this.#run().catch((error: unknown) => this.#finish(toError(error)));
  }

  // Message loop

  async #run() {
    for (;;) {
      const type = await this.#reader.u8();
      switch (type) {
        case serverMessageType.framebufferUpdate:
          await this.#readFramebufferUpdate();
          break;
        case serverMessageType.bell:
          break;
        case serverMessageType.serverCutText:
          await this.#readServerCutText();
          break;
        default:
          throw new RfbProtocolError(
            "unknown_message_type",
            `Unsupported server message type ${type}`,
          );
      }
      this.#notify();
    }
  }

  async #readFramebufferUpdate() {
    await this.#reader.bytes(1);
    const count = await this.#reader.u16();
    let content = false;
    for (let index = 0; index < count; index += 1) {
      const header = await this.#reader.bytes(12);
      const rect = {
        x: header.readUInt16BE(0),
        y: header.readUInt16BE(2),
        width: header.readUInt16BE(4),
        height: header.readUInt16BE(6),
        encoding: header.readInt32BE(8),
      };
      if (
        rect.encoding !== encoding.qemuExtendedKeyEvent &&
        rect.encoding !== encoding.qemuPointerTypeChange
      )
        content = true;
      await this.#readRectangle(rect);
    }
    this.#updates += 1;
    // QEMU answers these pseudo-encodings at once, in updates of their own,
    // before the pixels.
    if (content) this.#contentUpdates += 1;
    this.#lastUpdate = performance.now();
    if (this.#needFullRefresh) {
      this.#needFullRefresh = false;
      this.#requestUpdate(false);
    } else {
      this.#requestIncremental();
    }
  }

  /** Asks for the next incremental update, no sooner than `minUpdateIntervalMs` after the last request. */
  #requestIncremental() {
    const wait =
      this.#lastRequest + this.#minUpdateIntervalMs - performance.now();
    if (wait <= 0) {
      this.#requestUpdate(true);
      return;
    }
    if (this.#requestTimer) return;
    this.#requestTimer = setTimeout(() => this.#requestUpdate(true), wait);
  }

  async #readRectangle(rect: Rect) {
    const framebuffer = this.#framebuffer;
    switch (rect.encoding) {
      case encoding.raw: {
        framebuffer.assertInside(rect);
        const data = await this.#reader.bytes(rect.width * rect.height * 4);
        framebuffer.writeBgrx(rect, data);
        return;
      }
      case encoding.copyRect: {
        const source = await this.#reader.bytes(4);
        const from = {
          x: source.readUInt16BE(0),
          y: source.readUInt16BE(2),
          width: rect.width,
          height: rect.height,
        };
        framebuffer.assertInside(rect);
        framebuffer.assertInside(from);
        framebuffer.copy(from, rect.x, rect.y);
        return;
      }
      case encoding.zlib: {
        framebuffer.assertInside(rect);
        const expected = rect.width * rect.height * 4;
        const data = await this.#inflateRectangle(this.#zlib, expected);
        if (data.length !== expected) {
          throw new RfbProtocolError(
            "malformed",
            "A Zlib rectangle inflated to the wrong size",
          );
        }
        framebuffer.writeBgrx(rect, data);
        return;
      }
      case encoding.zrle: {
        framebuffer.assertInside(rect);
        const data = await this.#inflateRectangle(
          this.#zrle,
          maxZrleInflatedBytes(rect.width, rect.height),
        );
        decodeZrle(framebuffer, rect, data);
        return;
      }
      case encoding.desktopSize:
        this.#applySize(rect.width, rect.height);
        return;
      case encoding.extendedDesktopSize:
        await this.#readExtendedDesktopSize(rect);
        return;
      case encoding.qemuExtendedKeyEvent:
        this.#qemuKeyEvents = true;
        return;
      case encoding.qemuPointerTypeChange:
        this.#absolutePointer = rect.x !== 0;
        return;
      default:
        throw new RfbProtocolError(
          "unsupported_encoding",
          `The server sent encoding ${rect.encoding}, which was not requested`,
        );
    }
  }

  async #inflateRectangle(inflater: PersistentInflater, maxBytes: number) {
    const length = await this.#reader.u32();
    if (length > this.#maxCompressedBytes) {
      throw new RfbProtocolError(
        "over_limit",
        `A compressed rectangle of ${length} bytes exceeds the limit of ${this.#maxCompressedBytes}`,
      );
    }
    return inflater.inflate(await this.#reader.bytes(length), maxBytes);
  }

  async #readExtendedDesktopSize(rect: Rect) {
    const head = await this.#reader.bytes(4);
    const body = await this.#reader.bytes(head[0] * 16);
    const screens = Array.from({ length: head[0] }, (_, index) =>
      parseScreen(body, index * 16),
    );
    const reason = rect.x;
    const status = rect.y;
    if (status === desktopSizeStatus.ok) {
      this.#screens = screens;
      this.#applySize(rect.width, rect.height);
    }
    if (reason === desktopSizeReason.thisClient) {
      this.#resizeStatus = status;
    }
  }

  #applySize(width: number, height: number) {
    if (width < 1 || height < 1) {
      throw new RfbProtocolError("malformed", "The server sent an empty size");
    }
    if (width !== this.width || height !== this.height) {
      this.#framebuffer.resize(width, height);
      // The server repaints after a resize; ask for everything to be safe.
      this.#needFullRefresh = true;
    }
    this.#sizeEvents += 1;
  }

  async #readServerCutText() {
    const header = await this.#reader.bytes(7);
    const length = header.readInt32BE(3);
    const size = Math.abs(length);
    if (size > this.#maxClipboardBytes) {
      throw new RfbProtocolError(
        "over_limit",
        `ServerCutText carries ${size} bytes; the limit is ${this.#maxClipboardBytes}`,
      );
    }
    const body = await this.#reader.bytes(size);
    if (length >= 0) {
      this.#providedText = body.toString("latin1");
      this.#providedSeq += 1;
      this.#clipboardOffers += 1;
      return;
    }
    this.#onClipboard(parseExtendedClipboard(body, this.#maxClipboardBytes));
  }

  #onClipboard(message: ExtendedClipboardMessage) {
    switch (message.action) {
      case "caps": {
        const hasText = (message.formats & clipboardFlag.text) !== 0;
        this.#clipboardCaps = {
          text: hasText,
          textMaxBytes: hasText ? (message.sizes[0] ?? 0) : 0,
        };
        if (!this.#capsSent) {
          this.#capsSent = true;
          this.#send(encodeClipboardCaps(this.#maxClipboardBytes));
        }
        return;
      }
      case "request":
        if (
          message.formats & clipboardFlag.text &&
          this.#offeredText !== undefined
        ) {
          this.#send(encodeClipboardProvide(this.#offeredText));
          this.#requestedSeq += 1;
        }
        return;
      case "provide":
        if (message.text !== undefined) {
          this.#providedText = message.text;
          this.#providedSeq += 1;
        }
        return;
      case "notify":
        this.#clipboardOffers += 1;
        return;
      case "peek":
        return;
    }
  }

  // Calls

  async #setDesktopSize(
    width: number,
    height: number,
    timeoutMs: number,
  ): Promise<SetDesktopSizeResult> {
    this.#assertOpen();
    this.#resizeStatus = undefined;
    const first = this.#screens[0];
    const screen: ScreenRect = {
      id: first?.id ?? 0,
      x: 0,
      y: 0,
      width,
      height,
      flags: first?.flags ?? 0,
    };
    const sizeEvents = this.#sizeEvents;
    this.#send(encodeSetDesktopSize(width, height, [screen]));
    await this.#waitUntil(
      "The SetDesktopSize answer",
      timeoutMs,
      () => this.#resizeStatus !== undefined,
    );
    // The message loop sets the status while this call waits; TS cannot see that.
    const status =
      (this.#resizeStatus as number | undefined) ?? desktopSizeStatus.ok;
    if (status === desktopSizeStatus.forwarded) {
      try {
        await this.#waitUntil(
          "The forwarded desktop size",
          timeoutMs,
          () => this.#sizeEvents > sizeEvents,
        );
      } catch (error) {
        if (!(error instanceof RfbTimeoutError)) throw error;
      }
    }
    return {
      status,
      width: this.width,
      height: this.height,
      applied:
        (status === desktopSizeStatus.ok ||
          status === desktopSizeStatus.forwarded) &&
        this.width === width &&
        this.height === height,
    };
  }

  async #awaitClipboardCaps(timeoutMs: number) {
    try {
      await this.#waitUntil(
        "The clipboard capabilities",
        timeoutMs,
        () => this.#clipboardCaps !== undefined,
      );
    } catch (error) {
      if (error instanceof RfbTimeoutError) {
        throw new RfbUnsupportedError("extended_clipboard");
      }
      throw error;
    }
    if (!this.#clipboardCaps?.text) {
      throw new RfbUnsupportedError("extended_clipboard");
    }
  }

  // Plumbing

  #requestUpdate(incremental: boolean) {
    if (this.#isClosed) return;
    clearTimeout(this.#requestTimer);
    this.#requestTimer = undefined;
    this.#lastRequest = performance.now();
    this.#send(
      encodeFramebufferUpdateRequest(incremental, {
        x: 0,
        y: 0,
        width: this.width,
        height: this.height,
      }),
    );
  }

  #send(bytes: Buffer) {
    this.#assertOpen();
    this.#stream.write(bytes);
  }

  #assertOpen() {
    if (this.#isClosed) {
      throw this.#closedWith ?? new RfbStreamClosedError();
    }
  }

  #waitUntil(
    operation: string,
    timeoutMs: number,
    predicate: () => boolean,
  ): Promise<void> {
    this.#assertOpen();
    if (predicate()) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#waiters.delete(waiter);
        reject(new RfbTimeoutError(operation, timeoutMs));
      }, timeoutMs);
      const waiter: Waiter = {
        predicate,
        resolve: () => {
          clearTimeout(timer);
          resolve();
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      };
      this.#waiters.add(waiter);
    });
  }

  #notify() {
    for (const waiter of [...this.#waiters]) {
      if (waiter.predicate()) {
        this.#waiters.delete(waiter);
        waiter.resolve();
      }
    }
  }

  #finish(error: Error | undefined) {
    if (this.#isClosed) return;
    this.#isClosed = true;
    clearTimeout(this.#requestTimer);
    this.#closedWith = error;
    this.#zlib.close();
    this.#zrle.close();
    const reason = error ?? new RfbStreamClosedError();
    for (const waiter of [...this.#waiters]) {
      this.#waiters.delete(waiter);
      waiter.reject(reason);
    }
    this.#stream.destroy();
    this.#resolveClosed(error);
  }
}

const toError = (error: unknown): Error =>
  error instanceof Error ? error : new Error(String(error));
