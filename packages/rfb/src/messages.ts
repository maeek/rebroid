import {
  clientMessageType,
  qemuAudioOperation,
  qemuSubmessageType,
  serverMessageType,
} from "./constants";

export interface PixelFormat {
  bitsPerPixel: number;
  depth: number;
  bigEndian: boolean;
  trueColour: boolean;
  redMax: number;
  greenMax: number;
  blueMax: number;
  redShift: number;
  greenShift: number;
  blueShift: number;
}

export interface ScreenRect {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
  flags: number;
}

export interface UpdateRequestArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const pixelFormatBytes = 16;
export const screenBytes = 16;

export const parsePixelFormat = (
  bytes: Uint8Array,
  offset = 0,
): PixelFormat => {
  const view = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return {
    bitsPerPixel: view.readUInt8(offset),
    depth: view.readUInt8(offset + 1),
    bigEndian: view.readUInt8(offset + 2) !== 0,
    trueColour: view.readUInt8(offset + 3) !== 0,
    redMax: view.readUInt16BE(offset + 4),
    greenMax: view.readUInt16BE(offset + 6),
    blueMax: view.readUInt16BE(offset + 8),
    redShift: view.readUInt8(offset + 10),
    greenShift: view.readUInt8(offset + 11),
    blueShift: view.readUInt8(offset + 12),
  };
};

export const encodePixelFormat = (format: PixelFormat): Buffer => {
  const bytes = Buffer.alloc(pixelFormatBytes);
  bytes.writeUInt8(format.bitsPerPixel, 0);
  bytes.writeUInt8(format.depth, 1);
  bytes.writeUInt8(format.bigEndian ? 1 : 0, 2);
  bytes.writeUInt8(format.trueColour ? 1 : 0, 3);
  bytes.writeUInt16BE(format.redMax, 4);
  bytes.writeUInt16BE(format.greenMax, 6);
  bytes.writeUInt16BE(format.blueMax, 8);
  bytes.writeUInt8(format.redShift, 10);
  bytes.writeUInt8(format.greenShift, 11);
  bytes.writeUInt8(format.blueShift, 12);
  return bytes;
};

export const parseScreen = (bytes: Buffer, offset: number): ScreenRect => ({
  id: bytes.readUInt32BE(offset),
  x: bytes.readUInt16BE(offset + 4),
  y: bytes.readUInt16BE(offset + 6),
  width: bytes.readUInt16BE(offset + 8),
  height: bytes.readUInt16BE(offset + 10),
  flags: bytes.readUInt32BE(offset + 12),
});

export const encodeScreen = (screen: ScreenRect): Buffer => {
  const bytes = Buffer.alloc(screenBytes);
  bytes.writeUInt32BE(screen.id, 0);
  bytes.writeUInt16BE(screen.x, 4);
  bytes.writeUInt16BE(screen.y, 6);
  bytes.writeUInt16BE(screen.width, 8);
  bytes.writeUInt16BE(screen.height, 10);
  bytes.writeUInt32BE(screen.flags, 12);
  return bytes;
};

export const encodeSetPixelFormat = (format: PixelFormat): Buffer =>
  Buffer.concat([
    Buffer.from([clientMessageType.setPixelFormat, 0, 0, 0]),
    encodePixelFormat(format),
  ]);

export const encodeSetEncodings = (encodings: readonly number[]): Buffer => {
  const bytes = Buffer.alloc(4 + 4 * encodings.length);
  bytes.writeUInt8(clientMessageType.setEncodings, 0);
  bytes.writeUInt16BE(encodings.length, 2);
  encodings.forEach((value, index) => bytes.writeInt32BE(value, 4 + 4 * index));
  return bytes;
};

export const encodeFramebufferUpdateRequest = (
  incremental: boolean,
  area: UpdateRequestArea,
): Buffer => {
  const bytes = Buffer.alloc(10);
  bytes.writeUInt8(clientMessageType.framebufferUpdateRequest, 0);
  bytes.writeUInt8(incremental ? 1 : 0, 1);
  bytes.writeUInt16BE(area.x, 2);
  bytes.writeUInt16BE(area.y, 4);
  bytes.writeUInt16BE(area.width, 6);
  bytes.writeUInt16BE(area.height, 8);
  return bytes;
};

export const encodeKeyEvent = (down: boolean, keysym: number): Buffer => {
  const bytes = Buffer.alloc(8);
  bytes.writeUInt8(clientMessageType.keyEvent, 0);
  bytes.writeUInt8(down ? 1 : 0, 1);
  bytes.writeUInt32BE(keysym, 4);
  return bytes;
};

export const encodePointerEvent = (
  buttons: number,
  x: number,
  y: number,
): Buffer => {
  const bytes = Buffer.alloc(6);
  bytes.writeUInt8(clientMessageType.pointerEvent, 0);
  bytes.writeUInt8(buttons, 1);
  bytes.writeUInt16BE(x, 2);
  bytes.writeUInt16BE(y, 4);
  return bytes;
};

/** A ClientCutText with a signed length: positive for Latin-1 text, negative for the extended form. */
export const encodeClientCutText = (
  payload: Uint8Array,
  extended = false,
): Buffer => {
  const header = Buffer.alloc(8);
  header.writeUInt8(clientMessageType.clientCutText, 0);
  header.writeInt32BE(extended ? -payload.length : payload.length, 4);
  return Buffer.concat([header, payload]);
};

export const encodeEnableContinuousUpdates = (
  enable: boolean,
  area: UpdateRequestArea,
): Buffer => {
  const bytes = Buffer.alloc(10);
  bytes.writeUInt8(clientMessageType.enableContinuousUpdates, 0);
  bytes.writeUInt8(enable ? 1 : 0, 1);
  bytes.writeUInt16BE(area.x, 2);
  bytes.writeUInt16BE(area.y, 4);
  bytes.writeUInt16BE(area.width, 6);
  bytes.writeUInt16BE(area.height, 8);
  return bytes;
};

export const encodeClientFence = (
  flags: number,
  payload: Uint8Array = new Uint8Array(),
): Buffer => {
  const header = Buffer.alloc(9);
  header.writeUInt8(clientMessageType.clientFence, 0);
  header.writeUInt32BE(flags >>> 0, 4);
  header.writeUInt8(payload.length, 8);
  return Buffer.concat([header, payload]);
};

export const encodeSetDesktopSize = (
  width: number,
  height: number,
  screens: readonly ScreenRect[],
): Buffer => {
  const header = Buffer.alloc(8);
  header.writeUInt8(clientMessageType.setDesktopSize, 0);
  header.writeUInt16BE(width, 2);
  header.writeUInt16BE(height, 4);
  header.writeUInt8(screens.length, 6);
  return Buffer.concat([header, ...screens.map(encodeScreen)]);
};

export const encodeQemuExtendedKeyEvent = (
  down: boolean,
  keysym: number,
  keycode: number,
): Buffer => {
  const bytes = Buffer.alloc(12);
  bytes.writeUInt8(clientMessageType.qemu, 0);
  bytes.writeUInt8(qemuSubmessageType.extendedKeyEvent, 1);
  bytes.writeUInt16BE(down ? 1 : 0, 2);
  bytes.writeUInt32BE(keysym, 4);
  bytes.writeUInt32BE(keycode, 8);
  return bytes;
};

/** Operation 0 enables audio, 1 disables it; 2 sets the sample format (the format fields are required). */
export const encodeQemuAudio = (
  operation: 0 | 1 | 2,
  format?: { sampleFormat: number; channels: number; frequency: number },
): Buffer => {
  const bytes = Buffer.alloc(operation === 2 ? 10 : 4);
  bytes.writeUInt8(clientMessageType.qemu, 0);
  bytes.writeUInt8(qemuSubmessageType.audio, 1);
  bytes.writeUInt16BE(operation, 2);
  if (operation === 2) {
    if (!format) {
      throw new TypeError("Operation 2 needs a sample format");
    }
    bytes.writeUInt8(format.sampleFormat, 4);
    bytes.writeUInt8(format.channels, 5);
    bytes.writeUInt32BE(format.frequency, 6);
  }
  return bytes;
};

/** A fence the viewer must answer (rfbproto, ServerFence), once it has handled every message before it. */
/** QEMU's message about sound to a viewer. `data` belongs to the operation of that name. */
export const encodeQemuAudioFromServer = (
  operation: keyof typeof qemuAudioOperation,
  data?: Uint8Array,
): Buffer => {
  const header = Buffer.alloc(data ? 8 : 4);
  header.writeUInt8(serverMessageType.qemu, 0);
  header.writeUInt8(qemuSubmessageType.audio, 1);
  header.writeUInt16BE(qemuAudioOperation[operation], 2);
  if (!data) return header;
  header.writeUInt32BE(data.length, 4);
  return Buffer.concat([header, data]);
};

export const encodeServerFence = (payload: Uint8Array): Buffer => {
  const request = 1 << 31;
  const blockBefore = 1;
  const header = Buffer.alloc(9);
  header.writeUInt8(serverMessageType.serverFence, 0);
  header.writeInt32BE(request | blockBefore, 4);
  header.writeUInt8(payload.length, 8);
  return Buffer.concat([header, payload]);
};

/** Offers continuous updates the first time, and says that they have ended after that. */
export const encodeEndOfContinuousUpdates = (): Buffer =>
  Buffer.from([serverMessageType.endOfContinuousUpdates]);
