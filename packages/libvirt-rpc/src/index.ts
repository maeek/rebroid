// Public entry point. The XDR codec and framing stay internal.
export {
  connect,
  type ConnectOptions,
  type KeepaliveOptions,
  LibvirtClient,
} from "./client";
export type { LogEntry, Logger } from "./connection";
export { openDedicatedStream } from "./dedicated";
export { callsAnswered } from "./open-calls";
export { connectTls, type TlsTarget } from "./tls";
export { connectUnix } from "./unix";
export { EVENT_SEQUENCE, eventSequence } from "./events";
export type {
  DomainEventOptions,
  DomainEventPayloads,
  EventOptions,
  EventSubscription,
  NetworkEventOptions,
  NetworkEventPayloads,
  NodeDeviceEventOptions,
  NodeDeviceEventPayloads,
  StoragePoolEventOptions,
  StoragePoolEventPayloads,
  SupportedDomainEventID,
  SupportedNetworkEventID,
  SupportedNodeDeviceEventID,
  SupportedStoragePoolEventID,
} from "./events";
export {
  AuthenticationNotSupportedError,
  ConnectionClosedError,
  type ConnectionClosedReason,
  EventOverflowError,
  LibvirtError,
  ProtocolError,
  SshAuthenticationError,
  SshChannelRefusedError,
  SshHostKeyMismatchError,
  StreamOverflowError,
  UnknownProcedureError,
} from "./errors";
export * from "./generated/constants";
export type * from "./generated/protocol";
export { AuthType, remoteProcedures } from "./generated/protocol";
