// Public entry point. The DES implementation and the stream reader stay internal.
export {
  clientPixelFormat,
  RfbClient,
  type ClipboardOptions,
  type RfbClientOptions,
  type SetDesktopSizeOptions,
  type SetDesktopSizeResult,
  type SettledOptions,
} from "./client";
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
  RfbTimeoutError,
  RfbUnknownKeyError,
  RfbUnsupportedError,
  RfbUnsupportedSecurityError,
} from "./errors";
export {
  filterClientMessage,
  type FilterPolicy,
  type FilterResult,
} from "./filter";
export {
  keysymForCode,
  qemuKeycode,
  xtScancode,
  xtScancodes,
} from "./key-codes";
export {
  withContinuousUpdates,
  type ContinuousUpdatesOptions,
  type OpenPictures,
  type OpenSound,
  type PictureEvents,
  type PictureSource,
  type SoundEvents,
  type SoundSource,
} from "./continuous-updates";
export { encodePng } from "./png";
export {
  downstreamHandshake,
  type DownstreamHandshakeOptions,
  type DownstreamHandshakeResult,
  type RfbVersion,
  type ServerInit,
  upstreamHandshake,
  type UpstreamHandshakeOptions,
  type UpstreamHandshakeResult,
  upstreamInitHandshake,
  type UpstreamInitOptions,
  upstreamSecurityHandshake,
  type UpstreamSecurityOptions,
  type UpstreamSecurityResult,
  type ServerInitResult,
} from "./handshake";
export {
  encodeClientCutText,
  encodeClientFence,
  encodeEnableContinuousUpdates,
  encodeEndOfContinuousUpdates,
  encodeFramebufferUpdateRequest,
  encodeKeyEvent,
  encodePixelFormat,
  encodePointerEvent,
  encodeQemuAudio,
  encodeQemuAudioFromServer,
  encodeQemuExtendedKeyEvent,
  encodeScreen,
  encodeServerFence,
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
export {
  ServerMessageParser,
  type ServerMessageEnd,
  type ServerMessageType,
} from "./server-parser";
