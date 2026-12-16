// Length-prefixed RPC framing: a four-byte total length, a 24-byte header and
// the XDR payload.
import { ProtocolError } from "./errors";
import {
  decodeNetMessageHeader,
  encodeNetMessageHeader,
  type NetMessageHeader,
  VIR_NET_MESSAGE_HEADER_MAX,
  VIR_NET_MESSAGE_LEN_MAX,
  VIR_NET_MESSAGE_MAX,
} from "./generated/protocol";
import { XdrReader, XdrWriter } from "./xdr";

const MIN_FRAME = VIR_NET_MESSAGE_LEN_MAX + VIR_NET_MESSAGE_HEADER_MAX;
/**
 * libvirt's VIR_NET_MESSAGE_MAX excludes the length word
 * (virNetMessageDecodeLength), so a frame may be that much longer.
 */
const MAX_FRAME = VIR_NET_MESSAGE_LEN_MAX + VIR_NET_MESSAGE_MAX;

export interface Frame {
  header: NetMessageHeader;
  payload: Buffer;
}

export function encodeFrame(
  header: NetMessageHeader,
  payload: Uint8Array = new Uint8Array(0),
): Buffer {
  const writer = new XdrWriter();
  encodeNetMessageHeader(writer, header);
  const headerBytes = writer.bytes();
  const length = VIR_NET_MESSAGE_LEN_MAX + headerBytes.length + payload.length;
  if (length > VIR_NET_MESSAGE_MAX) {
    throw new RangeError(
      `message of ${length} bytes exceeds libvirt's ${VIR_NET_MESSAGE_MAX}-byte limit`,
    );
  }
  const frame = Buffer.allocUnsafe(length);
  frame.writeUInt32BE(length, 0);
  frame.set(headerBytes, VIR_NET_MESSAGE_LEN_MAX);
  frame.set(payload, VIR_NET_MESSAGE_LEN_MAX + headerBytes.length);
  return frame;
}

/**
 * Splits a byte stream into frames. The length is checked before the frame
 * buffer is allocated, and each frame is copied once into a buffer of its
 * own size.
 */
export class FrameDecoder {
  readonly #lengthBytes = Buffer.alloc(VIR_NET_MESSAGE_LEN_MAX);
  #lengthFilled = 0;
  #frame: Buffer | null = null;
  #frameFilled = 0;

  /**
   * Yields the complete frames in `chunk` as it is iterated, so frames
   * before a bad length are delivered first; throws ProtocolError when it
   * reaches the bad length.
   */
  *push(chunk: Buffer): Generator<Buffer, void> {
    let offset = 0;
    while (offset < chunk.length) {
      if (this.#frame === null) {
        const take = Math.min(
          VIR_NET_MESSAGE_LEN_MAX - this.#lengthFilled,
          chunk.length - offset,
        );
        chunk.copy(
          this.#lengthBytes,
          this.#lengthFilled,
          offset,
          offset + take,
        );
        this.#lengthFilled += take;
        offset += take;
        if (this.#lengthFilled < VIR_NET_MESSAGE_LEN_MAX) break;
        const length = this.#lengthBytes.readUInt32BE(0);
        if (length < MIN_FRAME || length > MAX_FRAME) {
          throw new ProtocolError(
            `frame length ${length} is outside ${MIN_FRAME}..${MAX_FRAME}`,
          );
        }
        this.#frame = Buffer.allocUnsafe(length);
        this.#lengthBytes.copy(this.#frame, 0);
        this.#frameFilled = VIR_NET_MESSAGE_LEN_MAX;
        this.#lengthFilled = 0;
      }
      const take = Math.min(
        this.#frame.length - this.#frameFilled,
        chunk.length - offset,
      );
      chunk.copy(this.#frame, this.#frameFilled, offset, offset + take);
      this.#frameFilled += take;
      offset += take;
      if (this.#frameFilled === this.#frame.length) {
        const frame = this.#frame;
        this.#frame = null;
        yield frame;
      }
    }
  }
}

export function decodeFrame(frame: Buffer): Frame {
  const reader = new XdrReader(
    frame.subarray(VIR_NET_MESSAGE_LEN_MAX, MIN_FRAME),
  );
  return {
    header: decodeNetMessageHeader(reader),
    payload: frame.subarray(MIN_FRAME),
  };
}
