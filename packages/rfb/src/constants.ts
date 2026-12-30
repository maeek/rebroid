/** Client-to-server message types (RFC 6143 section 7.5 and rfbproto). */
export const clientMessageType = {
  setPixelFormat: 0,
  setEncodings: 2,
  framebufferUpdateRequest: 3,
  keyEvent: 4,
  pointerEvent: 5,
  clientCutText: 6,
  enableContinuousUpdates: 150,
  clientFence: 248,
  setDesktopSize: 251,
  qemu: 255,
} as const;

export const qemuSubmessageType = { extendedKeyEvent: 0, audio: 1 } as const;

/** Server-to-client message types (RFC 6143 section 7.6). */
export const serverMessageType = {
  framebufferUpdate: 0,
  setColourMapEntries: 1,
  bell: 2,
  serverCutText: 3,
  endOfContinuousUpdates: 150,
  serverFence: 248,
  xvp: 250,
  qemu: 255,
} as const;

/** What QEMU's messages about sound say, in both directions of `qemuSubmessageType.audio`. */
export const qemuAudioOperation = { end: 0, begin: 1, data: 2 } as const;

/** Encoding numbers, as signed 32-bit values. */
export const encoding = {
  raw: 0,
  copyRect: 1,
  rre: 2,
  hextile: 5,
  zlib: 6,
  tight: 7,
  zrle: 16,
  jpeg: 21,
  h264: 50,
  desktopSize: -223,
  lastRect: -224,
  /** The first of ten. */
  compressionLevel0: -256,
  cursor: -239,
  /** The first of ten. */
  qualityLevel0: -32,
  qemuPointerTypeChange: -257,
  qemuExtendedKeyEvent: -258,
  qemuAudio: -259,
  tightPng: -260,
  qemuLedState: -261,
  desktopName: -307,
  extendedDesktopSize: -308,
  xvp: -309,
  fence: -312,
  continuousUpdates: -313,
  extendedMouseButtons: -316,
  vmwareCursor: 0x574d5664,
  /**
   * "OPUS", a number of this library's own. A viewer that lists it takes QEMU's
   * messages about sound with an Opus packet, of 20 ms in stereo at 48 kHz,
   * where QEMU puts samples.
   */
  opusAudio: 0x4f505553,
  /** 0xC0A1E5CE as a signed 32-bit value. */
  extendedClipboard: 0xc0a1e5ce | 0,
} as const;

/** Extended clipboard flags (rfbproto, Extended Clipboard Pseudo-Encoding). */
export const clipboardFlag = {
  text: 1 << 0,
  rtf: 1 << 1,
  html: 1 << 2,
  dib: 1 << 3,
  caps: 1 << 24,
  request: 1 << 25,
  peek: 1 << 26,
  notify: 1 << 27,
  provide: 1 << 28,
} as const;

/** ExtendedDesktopSize reasons (rectangle x) and statuses (rectangle y). */
export const desktopSizeReason = {
  server: 0,
  thisClient: 1,
  otherClient: 2,
} as const;

export const desktopSizeStatus = {
  ok: 0,
  prohibited: 1,
  outOfResources: 2,
  invalidLayout: 3,
  forwarded: 4,
} as const;

export const securityType = { none: 1, vncAuthentication: 2 } as const;

export const rfbLimits = {
  setEncodingsEntries: 64,
  /** Text, or the compressed payload of an extended message, in bytes. */
  clientCutTextBytes: 256 * 1024,
  clientFencePayloadBytes: 64,
  setDesktopSizeScreens: 16,
  /** The longest reason string or desktop name read from a server. */
  stringBytes: 64 * 1024,
} as const;
