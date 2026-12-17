// Public entry point. The XDR codec and framing stay internal.
export {
  connect,
  type ConnectOptions,
  type KeepaliveOptions,
  LibvirtClient,
} from "./client";
export type { LogEntry, Logger } from "./connection";
export { openDedicatedStream } from "./dedicated";
export {
  connectSsh,
  openSshSession,
  type SshConnectOptions,
  type SshSession,
  type SshSessionOptions,
  type SshTarget,
} from "./ssh";
export { connectTls, type TlsTarget } from "./tls";
export { connectUnix } from "./unix";
export type {
  DomainEventOptions,
  DomainEventPayloads,
  EventOptions,
  EventSubscription,
  NetworkEventOptions,
  NetworkEventPayloads,
  StoragePoolEventOptions,
  StoragePoolEventPayloads,
  SupportedDomainEventID,
  SupportedNetworkEventID,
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
