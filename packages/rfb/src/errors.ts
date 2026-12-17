export type RfbProtocolErrorCode =
  | "bad_length"
  | "malformed"
  | "over_limit"
  | "unknown_message_type"
  | "unknown_submessage_type"
  | "unsupported_version";

/** The peer sent something the protocol, or this library's limits, do not allow. */
export class RfbProtocolError extends Error {
  readonly code: RfbProtocolErrorCode;

  constructor(code: RfbProtocolErrorCode, message: string) {
    super(message);
    this.name = "RfbProtocolError";
    this.code = code;
  }
}

/** The server offers no security type this client implements (None, VNC Authentication). */
export class RfbUnsupportedSecurityError extends Error {
  readonly offered: readonly number[];

  constructor(offered: readonly number[]) {
    super(
      `The server offers no supported security type (offered: ${offered.join(", ") || "none"})`,
    );
    this.name = "RfbUnsupportedSecurityError";
    this.offered = offered;
  }
}

/** The server demands VNC Authentication and no password was given, or it rejected the response. */
export class RfbAuthenticationError extends Error {
  readonly code: "password_required" | "rejected";
  /** The server's reason; only RFB 3.8 sends one. */
  readonly reason: string | undefined;

  constructor(code: "password_required" | "rejected", reason?: string) {
    super(
      code === "password_required"
        ? "The server requires a VNC password"
        : `The server rejected the VNC password${reason ? `: ${reason}` : ""}`,
    );
    this.name = "RfbAuthenticationError";
    this.code = code;
    this.reason = reason;
  }
}

/** The server refused the connection and said why. */
export class RfbRefusedError extends Error {
  readonly reason: string;

  constructor(reason: string) {
    super(`The server refused the connection: ${reason}`);
    this.name = "RfbRefusedError";
    this.reason = reason;
  }
}

/** The stream ended or failed before the expected bytes arrived. */
export class RfbStreamClosedError extends Error {
  constructor(options?: ErrorOptions) {
    super("The stream closed before the RFB exchange finished", options);
    this.name = "RfbStreamClosedError";
  }
}
