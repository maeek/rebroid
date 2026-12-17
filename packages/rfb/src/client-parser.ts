import { clientMessageType, qemuSubmessageType, rfbLimits } from "./constants";
import { RfbProtocolError } from "./errors";
import {
  type PixelFormat,
  type ScreenRect,
  parsePixelFormat,
  parseScreen,
  screenBytes,
} from "./messages";

interface Raw {
  /** The exact bytes received, ready to forward. */
  raw: Buffer;
}

export type ClientMessage = Raw &
  (
    | { type: "setPixelFormat"; pixelFormat: PixelFormat }
    | { type: "setEncodings"; encodings: number[] }
    | {
        type: "framebufferUpdateRequest";
        incremental: boolean;
        x: number;
        y: number;
        width: number;
        height: number;
      }
    | { type: "keyEvent"; down: boolean; keysym: number }
    | { type: "pointerEvent"; buttons: number; x: number; y: number }
    | {
        type: "clientCutText";
        /** The length was negative: an extended clipboard message. */
        extended: boolean;
        /** The text length, or the length of the extended payload (flags included). */
        payloadLength: number;
      }
    | {
        type: "enableContinuousUpdates";
        enable: boolean;
        x: number;
        y: number;
        width: number;
        height: number;
      }
    | { type: "clientFence"; flags: number; payload: Buffer }
    | {
        type: "setDesktopSize";
        width: number;
        height: number;
        screens: ScreenRect[];
      }
    | {
        type: "qemuExtendedKeyEvent";
        down: boolean;
        keysym: number;
        keycode: number;
      }
    | { type: "qemuAudio"; operation: number }
  );

/**
 * Bytes needed to hold a message header; the longest header the length rules
 * read is the 9 bytes of ClientFence.
 */
const maxHeaderBytes = 9;

/**
 * Length of the message that starts with `header`, or the number of header
 * bytes still missing. Limits are enforced here, before the body arrives.
 */
const frameLength = (header: Buffer): { length: number } | { need: number } => {
  const type = header[0];
  switch (type) {
    case clientMessageType.setPixelFormat:
      return { length: 20 };
    case clientMessageType.framebufferUpdateRequest:
    case clientMessageType.enableContinuousUpdates:
      return { length: 10 };
    case clientMessageType.keyEvent:
      return { length: 8 };
    case clientMessageType.pointerEvent:
      return { length: 6 };
    case clientMessageType.setEncodings: {
      if (header.length < 4) return { need: 4 };
      const count = header.readUInt16BE(2);
      if (count > rfbLimits.setEncodingsEntries) {
        throw new RfbProtocolError(
          "over_limit",
          `SetEncodings lists ${count} encodings; the limit is ${rfbLimits.setEncodingsEntries}`,
        );
      }
      return { length: 4 + 4 * count };
    }
    case clientMessageType.clientCutText: {
      if (header.length < 8) return { need: 8 };
      const signed = header.readInt32BE(4);
      const size = Math.abs(signed);
      if (size > rfbLimits.clientCutTextBytes) {
        throw new RfbProtocolError(
          "over_limit",
          `ClientCutText carries ${size} bytes; the limit is ${rfbLimits.clientCutTextBytes}`,
        );
      }
      if (signed < 0 && size < 4) {
        throw new RfbProtocolError(
          "bad_length",
          "An extended ClientCutText must hold at least its 4-byte flags",
        );
      }
      return { length: 8 + size };
    }
    case clientMessageType.clientFence: {
      if (header.length < 9) return { need: 9 };
      const size = header.readUInt8(8);
      if (size > rfbLimits.clientFencePayloadBytes) {
        throw new RfbProtocolError(
          "over_limit",
          `ClientFence carries ${size} payload bytes; the limit is ${rfbLimits.clientFencePayloadBytes}`,
        );
      }
      return { length: 9 + size };
    }
    case clientMessageType.setDesktopSize: {
      if (header.length < 8) return { need: 8 };
      const screens = header.readUInt8(6);
      if (screens > rfbLimits.setDesktopSizeScreens) {
        throw new RfbProtocolError(
          "over_limit",
          `SetDesktopSize lists ${screens} screens; the limit is ${rfbLimits.setDesktopSizeScreens}`,
        );
      }
      return { length: 8 + screenBytes * screens };
    }
    case clientMessageType.qemu: {
      if (header.length < 2) return { need: 2 };
      const subtype = header[1];
      if (subtype === qemuSubmessageType.extendedKeyEvent)
        return { length: 12 };
      if (subtype !== qemuSubmessageType.audio) {
        throw new RfbProtocolError(
          "unknown_submessage_type",
          `Unknown QEMU client message subtype ${subtype}`,
        );
      }
      if (header.length < 4) return { need: 4 };
      const operation = header.readUInt16BE(2);
      if (operation === 0 || operation === 1) return { length: 4 };
      if (operation === 2) return { length: 10 };
      throw new RfbProtocolError(
        "bad_length",
        `Unknown QEMU audio operation ${operation}`,
      );
    }
    default:
      throw new RfbProtocolError(
        "unknown_message_type",
        `Unknown client message type ${type}`,
      );
  }
};

const decode = (raw: Buffer): ClientMessage => {
  switch (raw[0]) {
    case clientMessageType.setPixelFormat:
      return {
        type: "setPixelFormat",
        raw,
        pixelFormat: parsePixelFormat(raw, 4),
      };
    case clientMessageType.setEncodings:
      return {
        type: "setEncodings",
        raw,
        encodings: Array.from({ length: raw.readUInt16BE(2) }, (_, index) =>
          raw.readInt32BE(4 + 4 * index),
        ),
      };
    case clientMessageType.framebufferUpdateRequest:
      return {
        type: "framebufferUpdateRequest",
        raw,
        incremental: raw[1] !== 0,
        x: raw.readUInt16BE(2),
        y: raw.readUInt16BE(4),
        width: raw.readUInt16BE(6),
        height: raw.readUInt16BE(8),
      };
    case clientMessageType.keyEvent:
      return {
        type: "keyEvent",
        raw,
        down: raw[1] !== 0,
        keysym: raw.readUInt32BE(4),
      };
    case clientMessageType.pointerEvent:
      return {
        type: "pointerEvent",
        raw,
        buttons: raw[1],
        x: raw.readUInt16BE(2),
        y: raw.readUInt16BE(4),
      };
    case clientMessageType.clientCutText: {
      const signed = raw.readInt32BE(4);
      return {
        type: "clientCutText",
        raw,
        extended: signed < 0,
        payloadLength: Math.abs(signed),
      };
    }
    case clientMessageType.enableContinuousUpdates:
      return {
        type: "enableContinuousUpdates",
        raw,
        enable: raw[1] !== 0,
        x: raw.readUInt16BE(2),
        y: raw.readUInt16BE(4),
        width: raw.readUInt16BE(6),
        height: raw.readUInt16BE(8),
      };
    case clientMessageType.clientFence:
      return {
        type: "clientFence",
        raw,
        flags: raw.readUInt32BE(4),
        payload: raw.subarray(9),
      };
    case clientMessageType.setDesktopSize:
      return {
        type: "setDesktopSize",
        raw,
        width: raw.readUInt16BE(2),
        height: raw.readUInt16BE(4),
        screens: Array.from({ length: raw[6] }, (_, index) =>
          parseScreen(raw, 8 + screenBytes * index),
        ),
      };
    default:
      return raw[1] === qemuSubmessageType.extendedKeyEvent
        ? {
            type: "qemuExtendedKeyEvent",
            raw,
            down: raw.readUInt16BE(2) !== 0,
            keysym: raw.readUInt32BE(4),
            keycode: raw.readUInt32BE(8),
          }
        : { type: "qemuAudio", raw, operation: raw.readUInt16BE(2) };
  }
};

/**
 * A streaming parser over the closed set of client messages. Feed it chunks
 * of any size; it returns the messages those chunks complete. It holds at
 * most one incomplete message, and never more than the size limits allow.
 *
 * It throws a RfbProtocolError on an unknown type, a bad length or an
 * over-limit message, as soon as the header shows the problem, and then
 * keeps throwing: the stream cannot be resynchronised.
 */
export class ClientMessageParser {
  #chunks: Buffer[] = [];
  #buffered = 0;
  #failure: RfbProtocolError | undefined;

  /** Bytes held for an incomplete message. */
  get bufferedBytes(): number {
    return this.#buffered;
  }

  push(chunk: Uint8Array): ClientMessage[] {
    if (this.#failure) {
      throw this.#failure;
    }
    if (chunk.length > 0) {
      this.#chunks.push(
        Buffer.from(chunk.buffer, chunk.byteOffset, chunk.length),
      );
      this.#buffered += chunk.length;
    }
    const messages: ClientMessage[] = [];
    try {
      for (let message = this.#next(); message; message = this.#next()) {
        messages.push(message);
      }
    } catch (error) {
      if (error instanceof RfbProtocolError) {
        this.#failure = error;
      }
      throw error;
    }
    return messages;
  }

  #next(): ClientMessage | undefined {
    if (this.#buffered === 0) {
      return undefined;
    }
    const header = this.#peek(Math.min(maxHeaderBytes, this.#buffered));
    const frame = frameLength(header);
    const length = "length" in frame ? frame.length : undefined;
    if (length === undefined || this.#buffered < length) {
      return undefined;
    }
    return decode(this.#take(length));
  }

  #peek(count: number): Buffer {
    if (this.#chunks[0].length >= count) {
      return this.#chunks[0].subarray(0, count);
    }
    const header = Buffer.alloc(count);
    let filled = 0;
    for (const chunk of this.#chunks) {
      filled += chunk.copy(header, filled, 0, count - filled);
      if (filled === count) break;
    }
    return header;
  }

  #take(count: number): Buffer {
    this.#buffered -= count;
    const first = this.#chunks[0];
    if (first.length === count) {
      this.#chunks.shift();
      return first;
    }
    if (first.length > count) {
      this.#chunks[0] = first.subarray(count);
      return first.subarray(0, count);
    }
    const taken: Buffer[] = [];
    let remaining = count;
    while (remaining > 0) {
      const chunk = this.#chunks[0];
      if (chunk.length <= remaining) {
        taken.push(chunk);
        remaining -= chunk.length;
        this.#chunks.shift();
      } else {
        taken.push(chunk.subarray(0, remaining));
        this.#chunks[0] = chunk.subarray(remaining);
        remaining = 0;
      }
    }
    return Buffer.concat(taken);
  }
}
