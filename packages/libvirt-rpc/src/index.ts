// Public entry point. The XDR codec and framing stay internal.
export {
  connect,
  type ConnectOptions,
  type KeepaliveOptions,
  LibvirtClient,
} from "./client";
export type { LogEntry, Logger } from "./connection";
export { connectSsh, type SshTarget } from "./ssh";
export { connectTls, type TlsOptions } from "./tls";
export { connectUnix } from "./unix";
export {
  AuthenticationNotSupportedError,
  ConnectionClosedError,
  type ConnectionClosedReason,
  LibvirtError,
  ProtocolError,
  UnknownProcedureError,
} from "./errors";
export * from "./generated/constants";
export type * from "./generated/protocol";
export { AuthType, remoteProcedures } from "./generated/protocol";
