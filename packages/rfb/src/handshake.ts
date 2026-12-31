import type { Duplex } from "node:stream";
import { rfbLimits, securityType } from "./constants";
import { vncAuthResponse } from "./vnc-auth";
import {
  RfbAuthenticationError,
  RfbProtocolError,
  RfbRefusedError,
  RfbUnsupportedSecurityError,
} from "./errors";
import {
  type PixelFormat,
  parsePixelFormat,
  pixelFormatBytes,
} from "./messages";
import { readExact } from "./reader";

export type RfbVersion = "3.3" | "3.7" | "3.8";

export interface ServerInit {
  width: number;
  height: number;
  pixelFormat: PixelFormat;
  name: string;
}

export interface UpstreamHandshakeOptions {
  /** The ClientInit shared flag. QEMU with force-shared drops a client that sends 0. */
  shared: boolean;
  /** Needed only when the server demands VNC Authentication. Truncated to 8 bytes. */
  password?: string;
  signal?: AbortSignal;
}

export interface UpstreamHandshakeResult {
  version: RfbVersion;
  security: "none" | "vnc";
  serverInit: ServerInit;
  /** ServerInit exactly as received, to forward to a viewer unchanged. */
  serverInitBytes: Buffer;
}

const versionBytes = 12;

export const versionString = (version: RfbVersion): Buffer =>
  Buffer.from(`RFB 003.00${version.slice(2)}\n`, "latin1");

/**
 * RFC 6143 section 7.1.1: 3.3, 3.7 and 3.8 are the versions in use. A server
 * that announces 3.4 to 3.6 is treated as 3.3, and one newer than 3.8 (Apple
 * announces 3.889) as 3.8.
 */
const negotiateVersion = (announced: Buffer): RfbVersion => {
  const match = /^RFB (\d{3})\.(\d{3})\n$/.exec(announced.toString("latin1"));
  if (!match) {
    throw new RfbProtocolError(
      "malformed",
      "The peer sent no RFB version string",
    );
  }
  const major = Number(match[1]);
  const minor = Number(match[2]);
  if (major !== 3 || minor < 3) {
    throw new RfbProtocolError(
      "unsupported_version",
      `Unsupported RFB version ${major}.${minor}`,
    );
  }
  if (minor >= 8) return "3.8";
  return minor === 7 ? "3.7" : "3.3";
};

const readReason = async (stream: Duplex, signal?: AbortSignal) => {
  const length = (await readExact(stream, 4, signal)).readUInt32BE(0);
  if (length > rfbLimits.stringBytes) {
    throw new RfbProtocolError(
      "over_limit",
      `The peer sent a ${length}-byte string`,
    );
  }
  return (await readExact(stream, length, signal)).toString("utf8");
};

const readU32 = async (stream: Duplex, signal?: AbortSignal) =>
  (await readExact(stream, 4, signal)).readUInt32BE(0);

/** 3.3 has the server choose; 3.7 and later list the types and the client picks. */
const chooseSecurity = async (
  stream: Duplex,
  version: RfbVersion,
  signal?: AbortSignal,
): Promise<number> => {
  if (version === "3.3") {
    const chosen = await readU32(stream, signal);
    if (chosen === 0) {
      throw new RfbRefusedError(await readReason(stream, signal));
    }
    if (
      chosen !== securityType.none &&
      chosen !== securityType.vncAuthentication
    ) {
      throw new RfbUnsupportedSecurityError([chosen]);
    }
    return chosen;
  }
  const count = (await readExact(stream, 1, signal))[0];
  if (count === 0) {
    throw new RfbRefusedError(await readReason(stream, signal));
  }
  const offered = [...(await readExact(stream, count, signal))];
  const chosen = [securityType.none, securityType.vncAuthentication].find(
    (type) => offered.includes(type),
  );
  if (chosen === undefined) {
    throw new RfbUnsupportedSecurityError(offered);
  }
  stream.write(Buffer.from([chosen]));
  return chosen;
};

export interface ServerInitResult {
  serverInit: ServerInit;
  /** ServerInit exactly as received, to forward to a viewer unchanged. */
  serverInitBytes: Buffer;
}

const readServerInit = async (
  stream: Duplex,
  signal?: AbortSignal,
): Promise<ServerInitResult> => {
  const header = await readExact(stream, 4 + pixelFormatBytes + 4, signal);
  const nameLength = header.readUInt32BE(4 + pixelFormatBytes);
  if (nameLength > rfbLimits.stringBytes) {
    throw new RfbProtocolError(
      "over_limit",
      `The desktop name is ${nameLength} bytes`,
    );
  }
  const name = await readExact(stream, nameLength, signal);
  return {
    serverInit: {
      width: header.readUInt16BE(0),
      height: header.readUInt16BE(2),
      pixelFormat: parsePixelFormat(header, 4),
      name: name.toString("utf8"),
    },
    serverInitBytes: Buffer.concat([header, name]),
  };
};

export interface UpstreamSecurityOptions {
  /**
   * Needed only when the server demands VNC Authentication. Truncated to 8
   * bytes. A function is called only then, once the server waits for it.
   */
  password?: string | (() => Promise<string>);
  signal?: AbortSignal;
}

export interface UpstreamSecurityResult {
  version: RfbVersion;
  security: "none" | "vnc";
}

export interface UpstreamInitOptions {
  /** The ClientInit shared flag. QEMU with force-shared drops a client that sends 0. */
  shared: boolean;
  signal?: AbortSignal;
}

/**
 * The security phase of the RFB client handshake toward a server: version,
 * security (None preferred, else VNC Authentication) and SecurityResult. The
 * password is used here and nowhere after: a stream that this resolved for is
 * past authentication, and `upstreamInitHandshake` (or
 * `RfbClient.connect(stream, { securityDone: true })`) takes it from there.
 *
 * It reads in paused mode, so bytes after SecurityResult stay in the stream.
 * It writes without waiting for the flush; the caller must have an 'error'
 * listener on the stream, and a failed write surfaces in the next read.
 *
 * Rejects with RfbUnsupportedSecurityError (for example VeNCrypt or SASL),
 * RfbAuthenticationError (no password, or a wrong one), RfbRefusedError,
 * RfbProtocolError or RfbStreamClosedError.
 */
export const upstreamSecurityHandshake = async (
  stream: Duplex,
  options: UpstreamSecurityOptions = {},
): Promise<UpstreamSecurityResult> => {
  const { signal } = options;
  const version = negotiateVersion(
    await readExact(stream, versionBytes, signal),
  );
  stream.write(versionString(version));

  const chosen = await chooseSecurity(stream, version, signal);
  const useVnc = chosen === securityType.vncAuthentication;
  if (useVnc) {
    const { password } = options;
    if (password === undefined) {
      throw new RfbAuthenticationError("password_required");
    }
    const challenge = await readExact(stream, 16, signal);
    const answer = typeof password === "function" ? await password() : password;
    stream.write(vncAuthResponse(challenge, answer));
  }
  // RFB 3.8 always sends SecurityResult; earlier versions only after authentication.
  if (useVnc || version === "3.8") {
    if ((await readU32(stream, signal)) !== 0) {
      throw new RfbAuthenticationError(
        "rejected",
        version === "3.8" ? await readReason(stream, signal) : undefined,
      );
    }
  }
  return { version, security: useVnc ? "vnc" : "none" };
};

/**
 * The init phase of the RFB client handshake, for a stream that is past the
 * security phase: ClientInit with the shared flag, then ServerInit. Bytes
 * after ServerInit stay in the stream. Rejects with RfbProtocolError or
 * RfbStreamClosedError.
 */
export const upstreamInitHandshake = async (
  stream: Duplex,
  options: UpstreamInitOptions,
): Promise<ServerInitResult> => {
  stream.write(Buffer.from([options.shared ? 1 : 0]));
  return readServerInit(stream, options.signal);
};

/**
 * The whole RFB client handshake toward a server: the security phase, then
 * the init phase. See `upstreamSecurityHandshake` and `upstreamInitHandshake`.
 */
export const upstreamHandshake = async (
  stream: Duplex,
  options: UpstreamHandshakeOptions,
): Promise<UpstreamHandshakeResult> => {
  const security = await upstreamSecurityHandshake(stream, options);
  return {
    ...security,
    ...(await upstreamInitHandshake(stream, options)),
  };
};

export interface DownstreamHandshakeOptions {
  signal?: AbortSignal;
}

export interface DownstreamHandshakeResult {
  /** The viewer's ClientInit shared flag; the pipe ignores it. */
  shared: boolean;
}

/**
 * The RFB server handshake toward a viewer: offers 3.8 and security None
 * only, sends SecurityResult OK and reads ClientInit. ServerInit is the
 * caller's to send (the pipe forwards the upstream's bytes).
 *
 * Bytes after ClientInit stay in the stream. Rejects with RfbProtocolError
 * when the viewer answers anything but 3.8 or picks another security type.
 */
export const downstreamHandshake = async (
  stream: Duplex,
  options: DownstreamHandshakeOptions = {},
): Promise<DownstreamHandshakeResult> => {
  const { signal } = options;
  stream.write(versionString("3.8"));
  const answer = await readExact(stream, versionBytes, signal);
  if (!answer.equals(versionString("3.8"))) {
    throw new RfbProtocolError(
      "unsupported_version",
      "The viewer did not answer RFB 3.8",
    );
  }
  stream.write(Buffer.from([1, securityType.none]));
  const selected = (await readExact(stream, 1, signal))[0];
  if (selected !== securityType.none) {
    throw new RfbProtocolError(
      "malformed",
      `The viewer chose security type ${selected}, which was not offered`,
    );
  }
  stream.write(Buffer.alloc(4));
  return { shared: (await readExact(stream, 1, signal))[0] !== 0 };
};
