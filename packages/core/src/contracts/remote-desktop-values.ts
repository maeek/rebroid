/**
 * What the console and the orchestrator agree on about remote desktops and
 * that a browser may load: nothing here needs zod.
 */

export const remoteDesktopProtocols = ["rdp", "vnc", "ssh"] as const;
export type RemoteDesktopProtocol = (typeof remoteDesktopProtocols)[number];

export const remoteDesktopPorts: Readonly<
  Record<RemoteDesktopProtocol, number>
> = { rdp: 3389, vnc: 5900, ssh: 22 };

/** How much of its own decoration a Windows computer draws, which costs bandwidth. */
export const remoteDesktopEffects = ["reduced", "standard", "full"] as const;
export type RemoteDesktopEffects = (typeof remoteDesktopEffects)[number];

/** What a saved sign-in holds beside the user name. */
export const signInSecretTypes = ["none", "password", "key"] as const;
export type SignInSecretType = (typeof signInSecretTypes)[number];

export const remoteDesktopLimits = {
  /** Saved by one account. */
  perAccount: 50,
  /** Linked to one virtual machine. */
  perMachine: 10,
  /** Saved sign-ins of one account. */
  signIns: 50,
  host: 253,
  username: 256,
  domain: 255,
  password: 1_024,
  /** The command that an SSH connection starts instead of a shell. */
  command: 1_000,
  /** A private key in PEM or OpenSSH form, in characters. */
  privateKey: 16_384,
  /** An OpenSSH certificate, in characters. */
  certificate: 8_192,
  prompts: 8,
  terminalColumns: { min: 2, max: 500 },
  terminalRows: { min: 1, max: 300 },
} as const;

/** Whether remote desktops can connect from a host, for the account that asks. */
export const remoteDesktopHostStates = [
  "ready",
  /** Its agent is not connected. */
  "away",
  /** An administrator turned it off there, the host is gone, or Rebroid's own has no stream relay. */
  "off",
  /** Its agent is from before remote desktops could connect through one. */
  "outdated",
  /** The account has no zone with the host. */
  "not-allowed",
] as const;
export type RemoteDesktopHostState = (typeof remoteDesktopHostStates)[number];

const hostName =
  /^(?=.{1,253}$)[A-Za-z0-9_](?:[A-Za-z0-9_-]{0,62})(?:\.[A-Za-z0-9_](?:[A-Za-z0-9_-]{0,62}))*\.?$/;
const ipv6Address = /^[0-9A-Fa-f:.]{2,45}$/;

/**
 * Whether the text can be a host name or an IP address, without a scheme, a
 * port or brackets. Which of them Rebroid connects to is decided when a
 * session opens.
 */
export const isRemoteDesktopHost = (value: string): boolean =>
  value.length <= remoteDesktopLimits.host &&
  (hostName.test(value) || (value.includes(":") && ipv6Address.test(value)));

/** Why there is no connection to a computer. */
export const remoteDesktopProblems = [
  /** The name server of Rebroid's host does not know the name. */
  "name_unknown",
  /** Rebroid's own server, which only SSH may reach, and only while an administrator allows it. */
  "own_address",
  /** Never allowed: the containers on that server, and link-local, metadata and other special addresses. */
  "container_address",
  "reserved_address",
  /** The computer is there, and nothing listens on the port or a firewall rejects it. */
  "connection_refused",
  "no_route",
  "timed_out",
  /** Something accepted the connection and did not answer in the protocol. */
  "handshake_failed",
  /** An SSH server that takes none of the algorithms Rebroid offers. */
  "no_common_algorithm",
  /** An SSH server that took the sign-in and then opened no session. */
  "session_refused",
] as const;
export type RemoteDesktopProblem = (typeof remoteDesktopProblems)[number];

/** What a check of a connection looks at, in this order. */
export const remoteDesktopCheckSteps = [
  "name",
  "address",
  "port",
  "protocol",
  "identity",
] as const;
export type RemoteDesktopCheckStep = (typeof remoteDesktopCheckSteps)[number];

/** What a browser sends before a screen or a terminal opens, as JSON text on the session's socket. */
export type RemoteDesktopClientMessage =
  | {
      type: "sign-in";
      username?: string;
      password?: string;
      privateKey?: string;
      /** The OpenSSH certificate of the key. */
      certificate?: string;
      passphrase?: string;
    }
  /** The answers to `prompts`, in their order. */
  | { type: "answers"; answers: string[] }
  | { type: "resize"; cols: number; rows: number }
  /** How much of a terminal's output was drawn, so that more is sent. */
  | { type: "ack"; bytes: number };

/**
 * Why a private key could not be used. Nothing was sent to the server yet, so
 * the person can try again on the same connection.
 */
export const remoteDesktopKeyProblems = [
  /** The key is encrypted, and the passphrase is missing or does not open it. */
  "passphrase",
  /** It is no private key, damaged, of a kind that is not supported, or takes too long to open. */
  "key",
  /** It is no user certificate, damaged, or for another key. */
  "certificate",
  "certificate-expired",
] as const;
export type RemoteDesktopKeyProblem = (typeof remoteDesktopKeyProblems)[number];

/** What the orchestrator sends as JSON text; everything binary is the protocol or the terminal's output. */
export type RemoteDesktopServerMessage =
  /**
   * The server wants a sign-in. VNC takes a password only. `passphrase` is for
   * the private key of the saved sign-in, and the answer has nothing else. With
   * `problem` it is asked for again. `command` runs with that sign-in instead
   * of a shell, so the person sees it before they sign in.
   */
  | {
      type: "sign-in-needed";
      fields: "passphrase" | "password" | "username-password";
      problem?: RemoteDesktopKeyProblem;
      command?: string;
    }
  /** Questions of an SSH server, such as a one-time code. */
  | {
      type: "prompts";
      name: string;
      instructions: string;
      prompts: { text: string; echo: boolean }[];
    }
  /** The screen or terminal starts with the next binary message. */
  | { type: "ready"; encrypted: boolean }
  /** The shell ended. */
  | { type: "exit"; code: number | null };
