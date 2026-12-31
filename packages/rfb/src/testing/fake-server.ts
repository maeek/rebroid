import { deflateSync } from "node:zlib";
import { ClientMessageParser, type ClientMessage } from "../client-parser";
import {
  clipboardFlag,
  desktopSizeReason,
  desktopSizeStatus,
  encoding,
  securityType,
  serverMessageType,
} from "../constants";
import { vncAuthResponse } from "../vnc-auth";
import { versionString, type RfbVersion } from "../handshake";
import {
  encodePixelFormat,
  encodeScreen,
  type PixelFormat,
  type ScreenRect,
} from "../messages";
import { readExact } from "../reader";
import { createDuplexPair } from "./duplex-pair";
import type { Duplex } from "node:stream";

export const defaultPixelFormat: PixelFormat = {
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

/** How the server answers SetDesktopSize. */
export type FakeResizeBehavior =
  /** Applies the request and answers reason 1, status 0 (the default). */
  | { kind: "accept" }
  /** Answers reason 1 with this status (1 prohibited, 2 out of resources, 3 invalid layout). */
  | { kind: "reject"; status: 1 | 2 | 3 }
  /**
   * Answers status 4 ("request forwarded", as QEMU does: the guest decides)
   * and, when `followUp` is set, then sends an ExtendedDesktopSize with
   * reason 0 and that size. Without `followUp` the test sends the outcome.
   */
  | { kind: "forwarded"; followUp?: { width: number; height: number } };

export interface FakeRfbServerOptions {
  /** Requires VNC Authentication with this password. Without it, security None. */
  password?: string;
  /** The version the server announces. Default 3.8. */
  version?: RfbVersion;
  /** Overrides the offered security types (for example [19] for VeNCrypt). */
  securityTypes?: number[];
  /** The 16-byte VNC Authentication challenge. Random by default. */
  challenge?: Buffer;
  width?: number;
  height?: number;
  name?: string;
  pixelFormat?: PixelFormat;
  resize?: FakeResizeBehavior;
  /**
   * Behave like QEMU toward an RfbClient: the first FramebufferUpdateRequest
   * after a SetEncodings is answered the way QEMU 10 does: a client that
   * announced ExtendedDesktopSize gets one ExtendedDesktopSize rectangle
   * (reason 0, status 0) and no pixels, after the QEMU Extended Key Event
   * acknowledgement when it announced that, in an update of its own as
   * QEMU sends it. Without
   * the pseudo-encoding a black Raw frame comes at once.
   * Off by default, so earlier tests keep seeing only what they script.
   */
  qemuLike?: boolean;
  /** With `qemuLike`, acknowledge the QEMU Extended Key Event pseudo-encoding. Default true. */
  acknowledgeQemuKeys?: boolean;
  /** Answer SetEncodings that carry the extended clipboard pseudo-encoding with caps. Default true; false models a server without it. */
  extendedClipboard?: boolean;
  /** The text size limit the automatic clipboard caps message announces. Default 0 (everything goes through notify). */
  clipboardTextMaxBytes?: number;
}

export interface FakeRect {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Default 0 (Raw). */
  encoding?: number;
  /** The rectangle's data; Raw data must be width x height x bytes per pixel. */
  data?: Buffer;
}

export interface FakeExtendedDesktopSize {
  width: number;
  height: number;
  /** Default 0: a change by the server. */
  reason?: number;
  /** Default 0: no error. */
  status?: number;
  /** Default one screen covering the framebuffer. */
  screens?: ScreenRect[];
}

export interface FakeRfbServer {
  /** Opens a connection and returns the client's end. Connections are independent. */
  connect(): Duplex;
  /** Every client message received, across connections, in order. */
  readonly messages: readonly ClientMessage[];
  /** The shared flag of each ClientInit received. */
  readonly clientInits: readonly boolean[];
  /** VNC Authentication outcomes, in order. */
  readonly authResults: readonly ("ok" | "failed")[];
  /** Parser or protocol failures by the client, in order. */
  readonly errors: readonly Error[];
  /** The last SetEncodings list received. */
  readonly encodings: readonly number[];
  readonly width: number;
  readonly height: number;
  /** Resolves with the first message (already received or future) that matches. */
  waitForMessage(
    predicate: (message: ClientMessage) => boolean,
  ): Promise<ClientMessage>;
  /** Resolves when `count` ClientInits have been received. */
  waitForClients(count?: number): Promise<void>;
  /** Sends one FramebufferUpdate to every connection that finished its handshake. */
  sendFramebufferUpdate(rects: readonly FakeRect[]): void;
  /** Sends a DesktopSize pseudo-rectangle and takes the new size. */
  sendDesktopSize(width: number, height: number): void;
  /** Sends an ExtendedDesktopSize rectangle; a status 0 takes the new size. */
  sendExtendedDesktopSize(update: FakeExtendedDesktopSize): void;
  /** Writes these bytes, unframed, to every connection that finished its handshake. */
  sendRaw(bytes: Uint8Array): void;
  /** Sends legacy ServerCutText (Latin-1). */
  sendServerCutText(text: string): void;
  /** Sends the extended clipboard capabilities message. */
  sendClipboardCaps(formats?: number, maxSizes?: readonly number[]): void;
  /** Sends an extended clipboard notify for the given format flags (default text). */
  sendClipboardNotify(formats?: number): void;
  /** Sends an extended clipboard request for the given format flags (default text). */
  sendClipboardRequest(formats?: number): void;
  /** Sends an extended clipboard provide with these texts (UTF-8, zlib compressed). */
  sendClipboardProvide(text: string): void;
  /** Ends every connection. */
  close(): void;
}

interface Connection {
  stream: Duplex;
  ready: boolean;
  /** The client announced the extended clipboard pseudo-encoding. */
  extendedClipboard: boolean;
  /** The pseudo-encodings of the last SetEncodings still await their qemuLike announcement. */
  announcePending: boolean;
  advertised: readonly number[];
}

const u32 = (value: number) => {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32BE(value >>> 0);
  return bytes;
};

const bytesPerPixel = (format: PixelFormat) => format.bitsPerPixel / 8;

const clipboardCapsFlags =
  clipboardFlag.text |
  clipboardFlag.caps |
  clipboardFlag.request |
  clipboardFlag.peek |
  clipboardFlag.notify |
  clipboardFlag.provide;

/**
 * An in-memory RFB server for tests. It speaks 3.3, 3.7 or 3.8, optionally
 * with VNC Authentication, records what clients send and sends what the test
 * scripts. It does not wait for FramebufferUpdateRequests: every send goes
 * out at once, which a real server would delay until a request arrives.
 */
export const createFakeRfbServer = (
  options: FakeRfbServerOptions = {},
): FakeRfbServer => {
  const pixelFormat = options.pixelFormat ?? defaultPixelFormat;
  const messages: ClientMessage[] = [];
  const clientInits: boolean[] = [];
  const authResults: ("ok" | "failed")[] = [];
  const errors: Error[] = [];
  const connections = new Set<Connection>();
  const messageWaiters = new Set<{
    predicate: (message: ClientMessage) => boolean;
    resolve: (message: ClientMessage) => void;
  }>();
  const clientWaiters = new Set<{ count: number; resolve: () => void }>();
  let lastEncodings: number[] = [];
  let width = options.width ?? 640;
  let height = options.height ?? 480;
  const resize = options.resize ?? { kind: "accept" };

  const broadcast = (bytes: Buffer) => {
    for (const connection of connections) {
      if (connection.ready && !connection.stream.destroyed) {
        connection.stream.write(bytes);
      }
    }
  };

  const wholeScreen = (): ScreenRect[] => [
    { id: 0, x: 0, y: 0, width, height, flags: 0 },
  ];

  const rectangle = (rect: FakeRect): Buffer => {
    const encodingValue = rect.encoding ?? encoding.raw;
    const data = rect.data ?? Buffer.alloc(0);
    if (
      encodingValue === encoding.raw &&
      data.length !== rect.width * rect.height * bytesPerPixel(pixelFormat)
    ) {
      throw new RangeError("Raw data must be width x height x bytes per pixel");
    }
    const header = Buffer.alloc(12);
    header.writeUInt16BE(rect.x, 0);
    header.writeUInt16BE(rect.y, 2);
    header.writeUInt16BE(rect.width, 4);
    header.writeUInt16BE(rect.height, 6);
    header.writeInt32BE(encodingValue, 8);
    return Buffer.concat([header, data]);
  };

  const framebufferUpdate = (rects: readonly FakeRect[]): Buffer => {
    const header = Buffer.alloc(4);
    header.writeUInt8(serverMessageType.framebufferUpdate, 0);
    header.writeUInt16BE(rects.length, 2);
    return Buffer.concat([header, ...rects.map(rectangle)]);
  };

  const extendedDesktopSizeRect = (
    update: FakeExtendedDesktopSize,
  ): FakeRect => {
    const screens = update.screens ?? wholeScreen();
    const data = Buffer.concat([
      Buffer.from([screens.length, 0, 0, 0]),
      ...screens.map(encodeScreen),
    ]);
    return {
      x: update.reason ?? desktopSizeReason.server,
      y: update.status ?? desktopSizeStatus.ok,
      width: update.width,
      height: update.height,
      encoding: encoding.extendedDesktopSize,
      data,
    };
  };

  const sendExtendedDesktopSize = (update: FakeExtendedDesktopSize) => {
    if (!update.status) {
      width = update.width;
      height = update.height;
    }
    broadcast(framebufferUpdate([extendedDesktopSizeRect(update)]));
  };

  const cutText = (length: number, body: Buffer) => {
    const header = Buffer.alloc(8);
    header.writeUInt8(serverMessageType.serverCutText, 0);
    header.writeInt32BE(length, 4);
    return Buffer.concat([header, body]);
  };

  const extendedCutText = (flags: number, body = Buffer.alloc(0)) =>
    cutText(-(4 + body.length), Buffer.concat([u32(flags), body]));

  const sendClipboardCaps = (
    formats = clipboardFlag.text,
    maxSizes: readonly number[] = [0],
  ) => {
    broadcast(
      extendedCutText(
        (formats | clipboardCapsFlags) >>> 0,
        Buffer.concat(maxSizes.map(u32)),
      ),
    );
  };

  const handleResize = (
    message: Extract<ClientMessage, { type: "setDesktopSize" }>,
  ) => {
    if (resize.kind === "reject") {
      sendExtendedDesktopSize({
        width,
        height,
        reason: desktopSizeReason.thisClient,
        status: resize.status,
      });
      return;
    }
    if (resize.kind === "forwarded") {
      sendExtendedDesktopSize({
        width,
        height,
        reason: desktopSizeReason.thisClient,
        status: desktopSizeStatus.forwarded,
      });
      const followUp = resize.followUp;
      if (followUp) {
        setImmediate(() => sendExtendedDesktopSize({ ...followUp }));
      }
      return;
    }
    sendExtendedDesktopSize({
      width: message.width,
      height: message.height,
      reason: desktopSizeReason.thisClient,
      screens: message.screens,
    });
  };

  const blackRect = (): FakeRect => ({
    x: 0,
    y: 0,
    width,
    height,
    data: Buffer.alloc(width * height * bytesPerPixel(pixelFormat)),
  });

  /**
   * The first answer to a FramebufferUpdateRequest, as QEMU gives it: the
   * a client that announced ExtendedDesktopSize gets that rectangle (reason
   * 0, status 0) and no pixels: the framebuffer starts black and tests send
   * what else they need. A client that did not announce it gets a black
   * frame at once.
   */
  const announce = (connection: Connection) => {
    if (
      options.acknowledgeQemuKeys !== false &&
      connection.advertised.includes(encoding.qemuExtendedKeyEvent)
    ) {
      connection.stream.write(
        framebufferUpdate([
          {
            x: 0,
            y: 0,
            width: 0,
            height: 0,
            encoding: encoding.qemuExtendedKeyEvent,
          },
        ]),
      );
    }
    if (connection.advertised.includes(encoding.extendedDesktopSize)) {
      connection.stream.write(
        framebufferUpdate([extendedDesktopSizeRect({ width, height })]),
      );
      return;
    }
    connection.stream.write(framebufferUpdate([blackRect()]));
  };

  const onMessage = (connection: Connection, message: ClientMessage) => {
    messages.push(message);
    if (message.type === "setEncodings") {
      lastEncodings = message.encodings;
      connection.advertised = message.encodings;
      connection.announcePending = options.qemuLike === true;
      if (
        options.extendedClipboard !== false &&
        message.encodings.includes(encoding.extendedClipboard)
      ) {
        connection.extendedClipboard = true;
        // rfbproto: answer every SetEncodings that carries the pseudo-encoding with caps.
        connection.stream.write(
          extendedCutText(
            clipboardCapsFlags,
            u32(options.clipboardTextMaxBytes ?? 0),
          ),
        );
      }
    }
    if (message.type === "setDesktopSize") {
      handleResize(message);
    }
    if (
      message.type === "framebufferUpdateRequest" &&
      connection.announcePending
    ) {
      connection.announcePending = false;
      announce(connection);
    }
    for (const waiter of messageWaiters) {
      if (waiter.predicate(message)) {
        messageWaiters.delete(waiter);
        waiter.resolve(message);
      }
    }
  };

  const serverInit = () => {
    const name = Buffer.from(options.name ?? "fake", "utf8");
    const header = Buffer.alloc(4);
    header.writeUInt16BE(width, 0);
    header.writeUInt16BE(height, 2);
    return Buffer.concat([
      header,
      encodePixelFormat(pixelFormat),
      u32(name.length),
      name,
    ]);
  };

  const failure = (version: RfbVersion) =>
    version === "3.8"
      ? Buffer.concat([u32(1), u32(21), Buffer.from("Authentication failed")])
      : u32(1);

  /** Returns false when the client was turned away. */
  const authenticate = async (
    stream: Duplex,
    version: RfbVersion,
  ): Promise<boolean> => {
    const types = options.securityTypes ?? [
      options.password === undefined
        ? securityType.none
        : securityType.vncAuthentication,
    ];
    let chosen: number;
    if (version === "3.3") {
      chosen = types[0] ?? 0;
      stream.write(
        chosen === 0
          ? Buffer.concat([u32(0), u32(4), Buffer.from("none")])
          : u32(chosen),
      );
    } else if (types.length === 0) {
      stream.write(
        Buffer.concat([Buffer.from([0]), u32(4), Buffer.from("none")]),
      );
      return false;
    } else {
      stream.write(Buffer.from([types.length, ...types]));
      chosen = (await readExact(stream, 1))[0];
    }
    if (chosen === securityType.none) {
      if (version === "3.8") stream.write(u32(0));
      return true;
    }
    if (
      chosen !== securityType.vncAuthentication ||
      options.password === undefined
    ) {
      return false;
    }
    const challenge =
      options.challenge ??
      Buffer.from(crypto.getRandomValues(new Uint8Array(16)));
    stream.write(challenge);
    const response = await readExact(stream, 16);
    if (response.equals(vncAuthResponse(challenge, options.password))) {
      authResults.push("ok");
      stream.write(u32(0));
      return true;
    }
    authResults.push("failed");
    stream.write(failure(version));
    return false;
  };

  const run = async (connection: Connection) => {
    const { stream } = connection;
    stream.write(versionString(options.version ?? "3.8"));
    const reply = (await readExact(stream, 12)).toString("latin1");
    const version = (
      { "003.003": "3.3", "003.007": "3.7", "003.008": "3.8" } as const
    )[reply.slice(4, 11) as "003.003" | "003.007" | "003.008"];
    if (!version || !reply.startsWith("RFB ")) {
      throw new Error(`Unexpected client version ${JSON.stringify(reply)}`);
    }
    if (!(await authenticate(stream, version))) {
      stream.end();
      return;
    }
    clientInits.push((await readExact(stream, 1))[0] !== 0);
    stream.write(serverInit());
    connection.ready = true;
    for (const waiter of clientWaiters) {
      if (clientInits.length >= waiter.count) {
        clientWaiters.delete(waiter);
        waiter.resolve();
      }
    }
    const parser = new ClientMessageParser();
    stream.on("data", (chunk: Buffer) => {
      try {
        for (const message of parser.push(chunk)) {
          onMessage(connection, message);
        }
      } catch (error) {
        errors.push(error as Error);
        stream.destroy();
      }
    });
  };

  return {
    connect() {
      const [client, serverEnd] = createDuplexPair();
      const connection: Connection = {
        stream: serverEnd,
        ready: false,
        extendedClipboard: false,
        announcePending: false,
        advertised: [],
      };
      connections.add(connection);
      serverEnd.on("close", () => connections.delete(connection));
      serverEnd.on("error", () => undefined);
      run(connection).catch((error: unknown) => {
        // A client that hangs up mid-handshake is not a server failure.
        if (!serverEnd.destroyed) {
          errors.push(error as Error);
        }
        serverEnd.destroy();
      });
      return client;
    },
    messages,
    clientInits,
    authResults,
    errors,
    get encodings() {
      return lastEncodings;
    },
    get width() {
      return width;
    },
    get height() {
      return height;
    },
    waitForMessage(predicate) {
      const found = messages.find(predicate);
      if (found) return Promise.resolve(found);
      return new Promise((resolve) =>
        messageWaiters.add({ predicate, resolve }),
      );
    },
    waitForClients(count = 1) {
      if (clientInits.length >= count) return Promise.resolve();
      return new Promise((resolve) => clientWaiters.add({ count, resolve }));
    },
    sendFramebufferUpdate: (rects) => broadcast(framebufferUpdate(rects)),
    sendDesktopSize(newWidth, newHeight) {
      width = newWidth;
      height = newHeight;
      broadcast(
        framebufferUpdate([
          {
            x: 0,
            y: 0,
            width: newWidth,
            height: newHeight,
            encoding: encoding.desktopSize,
          },
        ]),
      );
    },
    sendExtendedDesktopSize,
    sendRaw: (bytes) => broadcast(Buffer.from(bytes)),
    sendServerCutText: (text) => {
      const body = Buffer.from(text, "latin1");
      broadcast(cutText(body.length, body));
    },
    sendClipboardCaps,
    sendClipboardNotify: (formats = clipboardFlag.text) =>
      broadcast(extendedCutText((clipboardFlag.notify | formats) >>> 0)),
    sendClipboardRequest: (formats = clipboardFlag.text) =>
      broadcast(extendedCutText((clipboardFlag.request | formats) >>> 0)),
    sendClipboardProvide(text) {
      // rfbproto: text is UTF-8 with CRLF line ends and a terminating NUL.
      const data = Buffer.from(`${text.replace(/\r?\n/g, "\r\n")}\0`, "utf8");
      const body = deflateSync(Buffer.concat([u32(data.length), data]));
      broadcast(
        extendedCutText(
          (clipboardFlag.provide | clipboardFlag.text) >>> 0,
          body,
        ),
      );
    },
    close() {
      for (const connection of connections) {
        connection.stream.end();
      }
    },
  };
};
