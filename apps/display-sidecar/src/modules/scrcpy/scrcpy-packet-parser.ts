import { BufferChunkQueue } from "./buffer-chunk-queue";

export const SCRCPY_CODEC_H264 = 0x68323634;
export const SCRCPY_CODEC_OPUS = 0x6f707573;

const SCRCPY_PACKET_HEADER_BYTES = 12;
const SCRCPY_PACKET_FLAG_SESSION = 0x80;
const SCRCPY_PACKET_FLAG_CONFIG = 0x40;
const SCRCPY_PACKET_FLAG_KEY_FRAME = 0x20;
const SCRCPY_PACKET_PTS_MASK = (1n << 61n) - 1n;
const MAX_SCRCPY_PACKET_BYTES = 16 * 1024 * 1024;

export interface ScrcpyPacket {
  data: Buffer;
  timestampUs: bigint;
  config: boolean;
  keyFrame: boolean;
}

interface ScrcpySessionPacket {
  width: number;
  height: number;
  clientResized: boolean;
}

interface ScrcpyPacketParserOptions {
  expectedCodec: number;
  allowSessionPackets: boolean;
  onPacket: (packet: ScrcpyPacket) => void;
  onDisabled?: () => void;
  onSessionPacket?: (packet: ScrcpySessionPacket) => void;
}

export class ScrcpyPacketParser {
  private readonly queue = new BufferChunkQueue();
  private codecRead = false;
  private pendingHeader: Buffer | null = null;
  private pendingPacketBytes = 0;

  constructor(private readonly options: ScrcpyPacketParserOptions) {}

  push(chunk: Buffer) {
    this.queue.push(chunk);

    if (!this.codecRead) {
      const codecHeader = this.queue.take(4);
      if (!codecHeader) return;
      const codec = codecHeader.readUInt32BE(0);
      this.codecRead = true;
      if (codec === 0) {
        this.options.onDisabled?.();
        this.queue.clear();
        return;
      }
      if (codec === 1) {
        throw new Error("scrcpy stream configuration failed on the device");
      }
      if (codec !== this.options.expectedCodec) {
        throw new Error(
          `Unexpected scrcpy stream codec: 0x${codec.toString(16)}`,
        );
      }
    }

    while (true) {
      if (!this.pendingHeader) {
        this.pendingHeader = this.queue.take(SCRCPY_PACKET_HEADER_BYTES);
        if (!this.pendingHeader) return;
      }

      if ((this.pendingHeader[0] & SCRCPY_PACKET_FLAG_SESSION) !== 0) {
        if (!this.options.allowSessionPackets) {
          throw new Error("Unexpected scrcpy session packet in audio stream");
        }
        this.options.onSessionPacket?.({
          width: this.pendingHeader.readUInt32BE(4),
          height: this.pendingHeader.readUInt32BE(8),
          clientResized: (this.pendingHeader[3] & 0x1) !== 0,
        });
        this.pendingHeader = null;
        continue;
      }

      if (!this.pendingPacketBytes) {
        this.pendingPacketBytes = this.pendingHeader.readUInt32BE(8);
      }
      if (
        !this.pendingPacketBytes ||
        this.pendingPacketBytes > MAX_SCRCPY_PACKET_BYTES
      ) {
        throw new Error(
          `Invalid scrcpy packet length: ${this.pendingPacketBytes}`,
        );
      }
      const data = this.queue.take(this.pendingPacketBytes);
      if (!data) return;

      const header = this.pendingHeader;
      const ptsAndFlags = header.readBigUInt64BE(0);
      this.options.onPacket({
        data,
        timestampUs: ptsAndFlags & SCRCPY_PACKET_PTS_MASK,
        config: (header[0] & SCRCPY_PACKET_FLAG_CONFIG) !== 0,
        keyFrame: (header[0] & SCRCPY_PACKET_FLAG_KEY_FRAME) !== 0,
      });
      this.pendingHeader = null;
      this.pendingPacketBytes = 0;
    }
  }
}
