// Public entry point. The XDR codec and framing stay internal.
export {
  connect,
  type ConnectOptions,
  type KeepaliveOptions,
  LibvirtClient,
} from "./client";
export type { LogEntry, Logger } from "./connection";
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
  UnknownProcedureError,
} from "./errors";
export * from "./generated/constants";
export type * from "./generated/protocol";
export { AuthType, remoteProcedures } from "./generated/protocol";
