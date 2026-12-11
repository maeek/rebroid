import type { Logger } from "@nestjs/common";
import type { ScrcpyMediaSink } from "./scrcpy.types";

const DEVICE_MESSAGE_CLIPBOARD = 0;
const DEVICE_MESSAGE_ACK_CLIPBOARD = 1;

/**
 * Relays complete scrcpy device messages from the control socket to the sink
 * and returns the bytes of an incomplete trailing message.
 */
export function forwardDeviceControlMessages(
  sink: ScrcpyMediaSink,
  sessionId: string,
  pending: Buffer,
  chunk: Buffer,
  logger: Logger,
) {
  let buffer = Buffer.concat([pending, chunk]);

  while (buffer.length > 0) {
    const type = buffer.readUInt8(0);

    if (type === DEVICE_MESSAGE_CLIPBOARD) {
      if (buffer.length < 5) {
        return buffer;
      }

      const length = buffer.readUInt32BE(1);
      if (buffer.length < 5 + length) {
        return buffer;
      }

      const text = buffer.subarray(5, 5 + length).toString("utf8");
      buffer = buffer.subarray(5 + length);
      sink.sendStatus({
        type: "clipboard",
        sessionId,
        text,
      });
      continue;
    }

    if (type === DEVICE_MESSAGE_ACK_CLIPBOARD) {
      if (buffer.length < 9) {
        return buffer;
      }

      buffer = buffer.subarray(9);
      continue;
    }

    logger.debug(
      `[scrcpy:${sessionId}] unsupported device control message ${type}; dropping ${buffer.length} bytes`,
    );
    return Buffer.alloc(0);
  }

  return buffer;
}
