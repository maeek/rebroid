// Public entry point. The DES implementation and the stream reader stay internal.
export { ClientMessageParser, type ClientMessage } from "./client-parser";
export {
  clientMessageType,
  clipboardFlag,
  desktopSizeReason,
  desktopSizeStatus,
  encoding,
  qemuSubmessageType,
  rfbLimits,
  securityType,
  serverMessageType,
} from "./constants";
export {
  RfbAuthenticationError,
  RfbProtocolError,
  type RfbProtocolErrorCode,
  RfbRefusedError,
  RfbStreamClosedError,
  RfbUnsupportedSecurityError,
} from "./errors";
export {
  filterClientMessage,
  type FilterPolicy,
  type FilterResult,
} from "./filter";
export {
  downstreamHandshake,
  type DownstreamHandshakeOptions,
  type DownstreamHandshakeResult,
  type RfbVersion,
  type ServerInit,
  upstreamHandshake,
  type UpstreamHandshakeOptions,
  type UpstreamHandshakeResult,
} from "./handshake";
export {
  encodeClientCutText,
  encodeClientFence,
  encodeEnableContinuousUpdates,
  encodeFramebufferUpdateRequest,
  encodeKeyEvent,
  encodePixelFormat,
  encodePointerEvent,
  encodeQemuAudio,
  encodeQemuExtendedKeyEvent,
  encodeScreen,
  encodeSetDesktopSize,
  encodeSetEncodings,
  encodeSetPixelFormat,
  parsePixelFormat,
  parseScreen,
  type PixelFormat,
  type ScreenRect,
  type UpdateRequestArea,
} from "./messages";
export { readExact } from "./reader";
