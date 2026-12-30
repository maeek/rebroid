import { Duplex } from "node:stream";
import { ClientMessageParser, type ClientMessage } from "./client-parser";
import { encoding, serverMessageType } from "./constants";
import {
  encodeEndOfContinuousUpdates,
  encodeFramebufferUpdateRequest,
  encodeKeyEvent,
  encodeQemuAudioFromServer,
  encodeServerFence,
  type PixelFormat,
  type UpdateRequestArea,
} from "./messages";
import { ServerMessageParser, type ServerMessageType } from "./server-parser";
import { UpdatePace, updatePaceLimits } from "./update-pace";
import { updateFenceBytes, updatesPerSecondOf } from "./update-rate";
import { VideoRate, videoQualityOf } from "./video-limits";

/** What a source of pictures tells. */
export interface PictureEvents {
  /** The answer to `ask`: one whole FramebufferUpdate. */
  update(message: Buffer): void;
  /** There will be no more, and nobody stopped it. */
  end(): void;
}

/** Makes the updates of a viewer that takes H.264, in place of the server. */
export interface PictureSource {
  /** Wants one update, once there is something new to show. */
  ask(): void;
  /** The viewer has nothing any more: the next update holds the whole screen. */
  refresh(): void;
  /** What the way to the viewer carries, and x264's quality. */
  limit(kbit: number, crf: number): void;
  stop(): void;
}

export type OpenPictures = (events: PictureEvents) => Promise<PictureSource>;

/** What a source of sound tells. */
export interface SoundEvents {
  /** There will be sound, whenever the machine makes some. */
  begin(): void;
  packet(opus: Buffer): void;
  /** There will be no more, and nobody stopped it. */
  end(): void;
}

export interface SoundSource {
  stop(): void;
}

export type OpenSound = (events: SoundEvents) => Promise<SoundSource>;

export interface ContinuousUpdatesOptions {
  /**
   * The server is QEMU. It has no continuous updates, so they are offered at
   * once, and it is kept from looking for changes less often. Another server is
   * waited for until its first update, because one that has them says so before.
   */
  isQemu?: boolean;
  /**
   * Opens what encodes the screen as video. It is used for a viewer that takes
   * H.264, and the server draws when it fails or ends.
   */
  openPictures?: OpenPictures;
  /** Opens the sound of the machine, for a viewer that lists `opusAudio`. */
  openSound?: OpenSound;
}

/**
 * QEMU looks for changes every 30 ms, and 50 ms less often after each look that
 * sent nothing, down to once in 3 seconds. It does that while it still packs
 * the last picture, too, which costs a large one half of its rate. Any message
 * but a request makes it look at the first pace again. A key that goes up
 * without having been down is the one that QEMU drops before the guest.
 */
const wakeUp = encodeKeyEvent(false, 0);
/** How often a picture that stands still is asked about, so a change shows soon. */
const wakeUpEveryMs = 100;

/** So much that the viewer has not taken yet makes new sound late, so it is left out. */
const maxWaitingBytes = 256 * 1024;

/** One read of a local socket. */
const bufferBytes = 64 * 1024;

const compressionLevelOf = (encodings: readonly number[]) => {
  const level = encodings.find(
    (value) =>
      value >= encoding.compressionLevel0 &&
      value <= encoding.compressionLevel0 + 9,
  );
  return level === undefined ? 0 : level - encoding.compressionLevel0;
};

/** Whether a message is an update with nothing but the image of the pointer. */
const isPointerImage = (start: Buffer) =>
  start.length >= 16 &&
  start[0] === serverMessageType.framebufferUpdate &&
  start.readUInt16BE(2) === 1 &&
  start.readInt32BE(12) === encoding.cursor;

/**
 * The viewer's end of a connection whose server gets continuous updates (RFB's
 * extension of that name) from here when it has none.
 *
 * Without them a server sends one update for each request, so a viewer gets one
 * for each round trip. QEMU also looks for changes less and less often while no
 * request waits. Here the next request is made beside the server, as soon as
 * the viewer's connection has room.
 *
 * A fence follows every picture. The viewer answers it once it has handled what
 * came before, which tells `UpdatePace` how fast the whole way to it is.
 *
 * QEMU also sends the image of the pointer, 17 kB of it, whenever the guest sets
 * it. Some guests do so each time the pointer moves, so one that the viewer has
 * already is left out.
 *
 * For a viewer that takes H.264, the pictures may come from a source of their
 * own. The server then keeps the rest: the pointer, the clipboard and the size.
 * Sound comes from a source too, between the messages of the server.
 */
class ContinuousUpdates extends Duplex {
  readonly #server: Duplex;
  readonly #isQemu: boolean;
  readonly #openPictures: OpenPictures | undefined;
  readonly #openSound: OpenSound | undefined;
  /** Null once the server's messages are not followed any more. */
  #messages: ServerMessageParser | null = new ServerMessageParser();
  readonly #requests = new ClientMessageParser();
  readonly #pace = new UpdatePace();
  readonly #rate = new VideoRate();
  #pixelFormat: PixelFormat | null = null;
  #compressionLevel = 0;
  /** Null for a viewer without video. */
  #videoQuality: number | null = null;
  #pictures: PictureSource | null = null;
  /** The use of a source, from opening it on. What an earlier one still says is ignored. */
  #video: { isAsked: boolean } | null = null;
  #hasVideoFailed = false;
  #toldLimit = "";
  /** The use of a source of sound, from opening it on, as `#video` is. */
  #sound: { source?: SoundSource } | null = null;
  #hasSoundFailed = false;
  #isInitialised = false;
  #isWanted = false;
  #isOffered = false;
  /** What the viewer wants kept up to date. Null while it asks for every update itself. */
  #area: UpdateRequestArea | null = null;
  #isAsked = false;
  #fence = 0;
  /** What went to the viewer since the last fence. */
  #bytesSinceFence = 0;
  #isInMessage = false;
  /** The parts of an image of the pointer that has not come whole yet. */
  #pointerParts: Buffer[] | null = null;
  /** The one that the viewer has. */
  #pointer: Buffer | null = null;
  /** Messages for the viewer that wait for the end of the server's. */
  #added: { message: Buffer; then?: () => void }[] = [];
  #timer: NodeJS.Timeout | undefined;
  /** The reader paused this stream. */
  #isHeld = false;

  constructor(server: Duplex, options: ContinuousUpdatesOptions) {
    super({ allowHalfOpen: false, highWaterMark: bufferBytes });
    this.#server = server;
    this.#isQemu = options.isQemu ?? false;
    this.#openPictures = options.openPictures;
    this.#openSound = options.openSound;
    server.on("data", (chunk: Buffer) => this.#receive(chunk));
    server.on("error", (error) => this.destroy(error));
    server.once("end", () => this.push(null));
    server.once("close", () => this.destroy());
  }

  /** Holds the server at once. Pictures that pile up here would be old when they leave. */
  override pause() {
    this.#isHeld = true;
    this.#server.pause();
    return super.pause();
  }

  override resume() {
    this.#isHeld = false;
    this.#server.resume();
    return super.resume();
  }

  override _read() {
    // Node also reads ahead while the reader is paused.
    if (!this.#isHeld) this.#server.resume();
  }

  override _write(
    chunk: Buffer,
    _encoding: BufferEncoding,
    done: (error?: Error | null) => void,
  ) {
    let passed: Buffer;
    try {
      passed = this.#passed(chunk);
    } catch (error) {
      done(error as Error);
      return;
    }
    if (passed.length === 0) done();
    else this.#server.write(passed, done);
  }

  override _final(done: () => void) {
    this.#server.end();
    done();
  }

  override _destroy(error: Error | null, done: (error?: Error | null) => void) {
    clearTimeout(this.#timer);
    this.#area = null;
    this.#stopVideo();
    this.#stopSound();
    this.#server.destroy();
    done(error);
  }

  // ---- from the viewer ----

  /** The viewer's bytes without the messages that are answered here. */
  #passed(chunk: Buffer): Buffer {
    // ClientInit is one byte.
    const init = this.#isInitialised ? 0 : 1;
    this.#isInitialised = true;
    const messages = this.#requests
      .push(chunk.subarray(init))
      .filter((message) => this.#passes(message));
    return Buffer.concat([
      chunk.subarray(0, init),
      ...messages.map(({ raw }) => raw),
    ]);
  }

  #passes(message: ClientMessage): boolean {
    switch (message.type) {
      case "setPixelFormat":
        this.#messages?.setPixelFormat(message.pixelFormat);
        this.#pixelFormat = message.pixelFormat;
        return true;
      case "setEncodings": {
        const { encodings } = message;
        this.#isWanted =
          encodings.includes(encoding.continuousUpdates) &&
          encodings.includes(encoding.fence);
        this.#compressionLevel = compressionLevelOf(encodings);
        this.#videoQuality = videoQualityOf(encodings, this.#pixelFormat);
        if (this.#isQemu) this.#offer();
        this.#chooseVideo();
        this.#chooseSound(encodings.includes(encoding.opusAudio));
        return true;
      }
      case "framebufferUpdateRequest":
        if (!this.#video) return true;
        if (!message.incremental) this.#pictures?.refresh();
        return false;
      case "enableContinuousUpdates": {
        if (!this.#isOffered) return true;
        const { x, y, width, height } = message;
        this.#area = message.enable ? { x, y, width, height } : null;
        // As a request that is not incremental does.
        if (message.enable) this.#pictures?.refresh();
        this.#ask();
        if (!message.enable) this.#add(encodeEndOfContinuousUpdates());
        return false;
      }
      case "clientFence":
        if (!this.#isOffered || message.payload.length !== updateFenceBytes)
          return true;
        this.#answered(message.payload.readUInt32BE(0));
        this.#ask();
        return false;
      default:
        return true;
    }
  }

  #answered(fence: number) {
    const arrived = this.#pace.arrived(fence, performance.now());
    if (!arrived || !this.#video) return;
    this.#rate.measured(arrived.bytes, arrived.ms);
    this.#tellLimit();
  }

  // ---- the video ----

  /** Starts or ends the video, as the viewer's list says. */
  #chooseVideo() {
    const isVideo =
      this.#videoQuality !== null && this.#isOffered && !this.#hasVideoFailed;
    if (isVideo && !this.#video) this.#startVideo();
    else if (!isVideo && this.#video) this.#leaveVideo();
    this.#setPace();
    this.#tellLimit();
  }

  #setPace() {
    const isVideo = this.#video !== null;
    this.#pace.updatesPerSecond = updatesPerSecondOf(
      this.#compressionLevel,
      isVideo,
    );
    this.#pace.leadMs = isVideo
      ? updatePaceLimits.videoLeadMs
      : updatePaceLimits.leadMs;
  }

  #startVideo() {
    if (!this.#openPictures) return;
    const video = { isAsked: false };
    this.#video = video;
    const isCurrent = () => this.#video === video;
    const failed = () => {
      if (!isCurrent()) return;
      this.#hasVideoFailed = true;
      this.#leaveVideo();
      this.#setPace();
    };
    this.#openPictures({
      update: (message) => {
        if (!isCurrent()) return;
        video.isAsked = false;
        this.#add(message, () => {
          if (this.#area) this.#addFence(this.#bytesSinceFence);
          this.#ask();
        });
      },
      end: failed,
    }).then((pictures) => {
      if (!isCurrent()) {
        pictures.stop();
        return;
      }
      this.#pictures = pictures;
      this.#toldLimit = "";
      this.#tellLimit();
      this.#ask();
    }, failed);
  }

  #stopVideo() {
    this.#video = null;
    this.#pictures?.stop();
    this.#pictures = null;
  }

  /** The server draws again, all of it, because what the viewer has may not be exact. */
  #leaveVideo() {
    this.#stopVideo();
    if (!this.#area) return;
    this.#isAsked = true;
    this.#server.write(encodeFramebufferUpdateRequest(false, this.#area));
    this.#ask();
  }

  /** Tells the source what the way carries, when that changed by more than a little. */
  #tellLimit() {
    if (!this.#pictures || this.#videoQuality === null) return;
    const step = Math.round(Math.log(this.#rate.kbit) / Math.log(1.1));
    const limit = `${step} ${this.#videoQuality}`;
    if (limit === this.#toldLimit) return;
    this.#toldLimit = limit;
    this.#pictures.limit(this.#rate.kbit, this.#videoQuality);
  }

  // ---- the sound ----

  #chooseSound(isWanted: boolean) {
    if (!isWanted) this.#stopSound();
    else if (!this.#sound && !this.#hasSoundFailed) this.#startSound();
  }

  #startSound() {
    if (!this.#openSound || !this.#messages) return;
    const sound: { source?: SoundSource } = {};
    this.#sound = sound;
    const isCurrent = () => this.#sound === sound;
    let hasBegun = false;
    const failed = () => {
      if (!isCurrent()) return;
      this.#hasSoundFailed = true;
      this.#sound = null;
      if (hasBegun) this.#add(encodeQemuAudioFromServer("end"));
    };
    this.#openSound({
      begin: () => {
        if (!isCurrent()) return;
        hasBegun = true;
        this.#add(encodeQemuAudioFromServer("begin"));
      },
      packet: (opus) => {
        if (!isCurrent() || this.#isBehind()) return;
        this.#add(encodeQemuAudioFromServer("data", opus));
      },
      end: failed,
    }).then((source) => {
      if (isCurrent()) sound.source = source;
      else source.stop();
    }, failed);
  }

  #stopSound() {
    this.#sound?.source?.stop();
    this.#sound = null;
  }

  #isBehind() {
    return this.#isHeld || this.readableLength > maxWaitingBytes;
  }

  // ---- from the server ----

  #receive(chunk: Buffer) {
    if (!this.#messages) {
      this.#pass(chunk);
      return;
    }
    let ends: ReturnType<ServerMessageParser["push"]>;
    try {
      ends = this.#messages.push(chunk);
    } catch (error) {
      // No viewer reads on from here either. One that asks for itself may say so.
      if (this.#isOffered) this.destroy(error as Error);
      else this.#giveUp(chunk);
      return;
    }
    let from = 0;
    for (const { type, end, isAside } of ends) {
      if (this.#answersForItself(type)) {
        this.#giveUp(chunk.subarray(from));
        return;
      }
      // A second offer would turn them off in the viewer.
      if (type !== "endOfContinuousUpdates")
        this.#passOnce(chunk.subarray(from, end), true);
      from = end;
      if (type === "framebufferUpdate") this.#updated(isAside);
      this.#flush();
    }
    if (from < chunk.length) this.#passOnce(chunk.subarray(from), false);
  }

  /** Passes a part of a message on, unless it brings the image of the pointer that the viewer has. */
  #passOnce(part: Buffer, isEnd: boolean) {
    if (!this.#isInMessage)
      this.#pointerParts = isPointerImage(part) ? [] : null;
    this.#isInMessage = !isEnd;
    if (!this.#pointerParts) {
      this.#pass(part);
      return;
    }
    this.#pointerParts.push(part);
    if (!isEnd) return;
    const image = Buffer.concat(this.#pointerParts);
    this.#pointerParts = null;
    if (this.#pointer?.equals(image)) return;
    this.#pointer = image;
    this.#pass(image);
  }

  #answersForItself(type: ServerMessageType) {
    return (
      !this.#isOffered &&
      (type === "endOfContinuousUpdates" || type === "serverFence")
    );
  }

  /** From here on, both directions pass as they are. */
  #giveUp(rest: Buffer) {
    this.#messages = null;
    this.#stopSound();
    for (const part of this.#pointerParts ?? []) this.#pass(part);
    this.#pointerParts = null;
    this.#pass(rest);
  }

  #pass(bytes: Buffer) {
    this.#bytesSinceFence += bytes.length;
    if (!this.push(bytes)) this.#server.pause();
  }

  /** An update came. One without a picture may still have been the answer of the server. */
  #updated(isAside: boolean) {
    this.#isAsked = false;
    if (!this.#isOffered) this.#offer();
    else if (this.#area && !isAside) this.#addFence(this.#bytesSinceFence);
    this.#ask();
  }

  // ---- in between ----

  #offer() {
    if (!this.#messages || !this.#isWanted || this.#isOffered) return;
    this.#isOffered = true;
    this.#add(encodeEndOfContinuousUpdates());
    // It measures the way while that is still empty.
    this.#addFence(0);
  }

  #addFence(bytes: number) {
    this.#fence = (this.#fence + 1) >>> 0;
    const payload = Buffer.alloc(updateFenceBytes);
    payload.writeUInt32BE(this.#fence);
    payload.writeUInt32BE(Math.ceil(this.#pace.delayMs ?? 0), 4);
    this.#pace.sent(this.#fence, bytes, performance.now());
    this.#add(encodeServerFence(payload));
    this.#bytesSinceFence = 0;
  }

  /** `then` runs when the message has left. */
  #add(message: Buffer, then?: () => void) {
    this.#added.push({ message, then });
    if (!this.#messages?.isInMessage) this.#flush();
  }

  #flush() {
    for (let next = this.#added.shift(); next; next = this.#added.shift()) {
      this.#pass(next.message);
      next.then?.();
    }
  }

  /** Asks for the next update, now or once the viewer's connection has room. */
  #ask() {
    clearTimeout(this.#timer);
    if (!this.#area) return;
    // It is asked once it is open.
    if (this.#video && !this.#pictures) return;
    if (this.#video?.isAsked ?? this.#isAsked) {
      this.#keepAwake();
      return;
    }
    const waitMs = this.#pace.waitMs(performance.now());
    if (waitMs === null) return;
    if (waitMs > 0) {
      this.#timer = setTimeout(() => this.#ask(), waitMs);
      return;
    }
    if (this.#video) {
      this.#video.isAsked = true;
      this.#pictures?.ask();
    } else {
      this.#isAsked = true;
      this.#server.write(encodeFramebufferUpdateRequest(true, this.#area));
    }
    this.#keepAwake();
  }

  /** While a request waits at QEMU, it goes on looking for changes. */
  #keepAwake() {
    if (!this.#isQemu) return;
    this.#server.write(wakeUp);
    this.#timer = setTimeout(() => this.#keepAwake(), wakeUpEveryMs);
  }
}

/**
 * Puts continuous updates between a viewer and a VNC server that is past the
 * security handshake, with ClientInit still to come. It takes over the stream.
 *
 * Nothing changes for a viewer that does not list them, for a server that has
 * them itself, and for one that sends what the library cannot follow. So it can
 * stand on the way more than once: the one next to the server counts.
 */
export const withContinuousUpdates = (
  server: Duplex,
  options: ContinuousUpdatesOptions = {},
): Duplex => {
  const viewer = new ContinuousUpdates(server, options);
  // As with a socket, a failure is also seen by who reads or writes.
  viewer.on("error", () => undefined);
  return viewer;
};
