import type { ScrcpyPacket } from "./scrcpy-packet-parser";

export class ScrcpyVideoPacketStats {
  configPackets = 0;
  mediaPackets = 0;
  keyFrames = 0;

  record(packet: ScrcpyPacket): void {
    if (packet.config) {
      this.configPackets++;
    } else {
      this.mediaPackets++;
      if (packet.keyFrame) this.keyFrames++;
    }
  }
}
