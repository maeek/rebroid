import { createHash } from "node:crypto";
import { Duplex } from "node:stream";
import {
  type Channel,
  Client,
  type ClientCallback,
  type ClientChannel,
  type ServerHostKeyAlgorithm,
  utils,
} from "ssh2";
import { type ConnectOptions, handshake, type LibvirtClient } from "./client";
import {
  ConnectionClosedError,
  SshAuthenticationError,
  SshChannelRefusedError,
  SshHostKeyMismatchError,
} from "./errors";
import { type AttemptOptions, checkAddress, withAttempt } from "./socket";

// The SSH errors live in the main entry too, so callers can check them
// without loading ssh2; they are repeated here for convenience.
export {
  SshAuthenticationError,
  SshChannelRefusedError,
  SshHostKeyMismatchError,
} from "./errors";

const DEFAULT_SSH_PORT = 22;
/** SSH-level liveness probes, so a vanished host ends the connection. */
const KEEPALIVE_INTERVAL = 30_000;
const KEEPALIVE_COUNT_MAX = 3;
/** How long a graceful close waits for the peer before dropping the socket. */
const CLOSE_GRACE = 1_000;
/** Host key algorithm families, in the order a fingerprint-only pin tries them. */
const HOST_KEY_FAMILIES = [
  "ssh-ed25519",
  "ecdsa-sha2-nistp256",
  "ecdsa-sha2-nistp384",
  "ecdsa-sha2-nistp521",
  "rsa",
];
/**
 * The family of the key each fingerprint matched, which later connections offer
 * first: a server counts every connection that ends before the login.
 */
const matchedFamilies = new Map<string, string>();
/** libvirt's default system socket, used by the `nc` fallback. */
const DEFAULT_SOCKET = "/var/run/libvirt/libvirt-sock";
const DEFAULT_READ_ONLY_SOCKET = "/var/run/libvirt/libvirt-sock-ro";
/** Keeps the end of the remote command's stderr for the error when it exits. */
const STDERR_LIMIT = 4096;

export interface SshTarget {
  /** Host name or address of the libvirt host. */
  host: string;
  /** Defaults to 22. */
  port?: number;
  username: string;
  /** The client's private key, in OpenSSH, PEM or PPK format. */
  privateKey: string | Buffer;
  /** Decrypts an encrypted `privateKey`. */
  passphrase?: string | Buffer;
  /**
   * The host key the server must present: its OpenSSH fingerprint
   * (`SHA256:...`, as `ssh-keygen -lf` prints it) or its public key line
   * (`ssh-ed25519 AAAA...`). Any other key fails with
   * `SshHostKeyMismatchError` before the client authenticates. A public key
   * line makes the client accept only that key's algorithm. A fingerprint
   * does not name an algorithm, so the client tries each key type the server
   * may hold, with one more connection per mismatching type, until it finds
   * the type once.
   */
  hostKey: string;
  /**
   * The daemon socket on the remote host for the `nc` fallback. Defaults to
   * `/var/run/libvirt/libvirt-sock` (`libvirt-sock-ro` when read-only).
   */
  socketPath?: string;
}

/**
 * `timeout` (20 s by default) covers the whole connection attempt: TCP, SSH
 * handshake, authentication, the remote command and the libvirt handshake.
 */
export type SshConnectOptions = ConnectOptions;

/** What a pinned host key accepts: its match test and, if known, its algorithms. */
interface HostKeyPin {
  matches: (key: Buffer) => boolean;
  /** The host key algorithms to offer; `null` for a fingerprint-only pin. */
  algorithms: string[] | null;
  fingerprint: string;
}

/**
 * Connects over SSH, as `qemu+ssh://` does: the remote host runs
 * `virt-ssh-helper <uri>` (libvirt 6.8+) or, without it, `nc -U <socket>`,
 * and the RPC protocol flows over that command's stdio. Only the given key
 * and host key are used; nothing is read from `~/.ssh` or an agent.
 *
 * Failures before the libvirt handshake reject with
 * `SshHostKeyMismatchError` (carrying the presented key's fingerprint),
 * `SshAuthenticationError`, or `ConnectionClosedError` whose cause is the
 * SSH error, a `TimeoutError` or the remote command's exit. Abort rejects
 * with the signal's reason. Once connected, losing the SSH connection or
 * the remote command ends the client with `ConnectionClosedError`, and
 * closing the client closes the SSH connection.
 */
export async function connectSsh(
  target: SshTarget,
  options: SshConnectOptions,
): Promise<LibvirtClient> {
  const { host, port, pin, request } = checkTarget(target, true);

  return withAttempt(
    `ssh connection to ${host}:${port}`,
    options,
    async (signal) => {
      const { ssh, channel, exit } = await connectPinned(
        request,
        pin,
        signal,
        startCommand(`sh -c ${shellQuote(remoteScript(target, options))}`),
      );
      return handshake(
        new SshChannelDuplex(ssh, channel, exit),
        options,
        signal,
      );
    },
  );
}

/**
 * Opens an SSH session to the host without running a command, with the
 * checks `connectSsh` makes: the pinned host key, the key algorithms,
 * keepalive probes, `timeout` and `signal`. Channels are opened on the
 * session with `openStreamLocal` and `openTcp`. Failures reject as
 * `connectSsh`'s do, except that none involves a remote command.
 */
export async function openSshSession(
  target: SshTarget,
  options: SshSessionOptions = {},
): Promise<SshSession> {
  const { host, port, pin, request } = checkTarget(target, false);

  return withAttempt(`ssh connection to ${host}:${port}`, options, (signal) =>
    connectPinned(request, pin, signal, (ssh, resolve) =>
      resolve(new OpenSshSession(ssh)),
    ),
  );
}

/** `timeout` and `signal` limit the connection attempt only. */
export type SshSessionOptions = AttemptOptions;

/** One SSH connection to a host that carries channels to Unix sockets and TCP ports. */
export interface SshSession {
  /**
   * Opens a `direct-streamlocal@openssh.com` channel to the Unix socket at
   * `socketPath` on the host and resolves once the server has confirmed it.
   * The server's refusal rejects with `SshChannelRefusedError`. Losing or
   * closing the session rejects with `ConnectionClosedError`. Aborting
   * `signal` before the channel opens rejects with its reason; aborting it
   * afterwards destroys the channel. Destroying the Duplex closes the channel.
   */
  openStreamLocal(socketPath: string, signal?: AbortSignal): Promise<Duplex>;
  /**
   * Opens a `direct-tcpip` channel: the server connects to `port` of `host`,
   * as it sees them. It settles, fails and aborts as `openStreamLocal` does.
   */
  openTcp(host: string, port: number, signal?: AbortSignal): Promise<Duplex>;
  /** Resolves when the SSH connection has ended, however it ended. */
  readonly closed: Promise<void>;
  /** Closes every channel and the SSH connection; resolves once it has ended. */
  close(): Promise<void>;
}

/**
 * Validates the target before connecting. `command` says the connection
 * runs the libvirt command and carries RPC, not a session's channels.
 */
function checkTarget(target: SshTarget, command: boolean) {
  const { host } = target;
  const port = checkAddress("ssh", host, target.port, DEFAULT_SSH_PORT);
  const pin = parseHostKey(target.hostKey);
  const privateKey = utils.parseKey(target.privateKey, target.passphrase);
  if (privateKey instanceof Error) {
    throw new RangeError(`invalid ssh private key: ${privateKey.message}`);
  }
  const request: ConnectRequest = {
    host,
    port,
    username: target.username,
    privateKey: target.privateKey,
    passphrase: target.passphrase,
    strictVendor: command,
    compress: command,
  };
  return { host, port, pin, request };
}

/** What `connectPinned` connects as; the SSH host and credentials. */
interface ConnectRequest {
  host: string;
  port: number;
  username: string;
  privateKey: string | Buffer;
  passphrase: string | Buffer | undefined;
  /**
   * ssh2's vendor check, which refuses OpenSSH-only requests (Unix-socket
   * channels) on a server that does not say it is OpenSSH. `connectSsh` only
   * runs a command and keeps the default; a session turns it off, because a
   * refusal from the server says more than the check does.
   */
  strictVendor: boolean;
  /**
   * Whether to offer zlib compression. Libvirt replies are XML and typed
   * parameter lists, which shrink several times over and are otherwise the
   * bulk of what a slow link carries. A session's channels carry console
   * data, which is binary or already compressed, so it keeps compression off.
   */
  compress: boolean;
}

/**
 * Runs once the connection is authenticated. It calls `resolve` with the
 * result, or `fail` to end the attempt, which then closes the connection.
 */
type StartReady<T> = (
  ssh: Client,
  resolve: (value: T) => void,
  fail: (error: unknown) => void,
) => void;

/** The remote command's exit, recorded from the moment the channel opens. */
interface ExitRecord {
  status: string | null;
}

interface StartedCommand {
  ssh: Client;
  channel: ClientChannel;
  exit: ExitRecord;
}

/**
 * Starts `command` on the remote host, as an exec request. The exit status
 * is recorded in the exec callback, before the promise settles: a command
 * that fails at once sends it right after the exec reply, and ssh2 emits
 * that `exit` event only once.
 */
const startCommand =
  (command: string): StartReady<StartedCommand> =>
  (ssh, resolve, fail) => {
    ssh.exec(command, (error, channel) => {
      if (error) {
        fail(
          new ConnectionClosedError(
            "socket-closed",
            `ssh could not start the remote command: ${error.message}`,
            { cause: error },
          ),
        );
        return;
      }
      const exit: ExitRecord = { status: null };
      channel.on("exit", (code: number | null, exitSignal?: string) => {
        exit.status = code === null ? `signal ${exitSignal}` : `code ${code}`;
      });
      resolve({ ssh, channel, exit });
    });
  };

/** The algorithm family of a host key algorithm or key type name. */
const familyOf = (algorithm: string): string =>
  algorithm === "ssh-rsa" || algorithm.startsWith("rsa-sha2-")
    ? "rsa"
    : algorithm;

const algorithmsOf = (family: string): string[] =>
  family === "rsa" ? ["rsa-sha2-512", "rsa-sha2-256", "ssh-rsa"] : [family];

/** The key type name at the start of a public key blob. */
const blobType = (key: Buffer): string =>
  key.subarray(4, 4 + key.readUInt32BE(0)).toString("latin1");

/**
 * Connects offering only the pinned key's algorithms. A
 * fingerprint-only pin names no algorithm, so when the server presents a
 * key of another type, it retries with the types not yet seen. The first
 * mismatch is the error when none matches.
 */
async function connectPinned<T>(
  request: ConnectRequest,
  pin: HostKeyPin,
  signal: AbortSignal,
  start: StartReady<T>,
): Promise<T> {
  const excluded = new Set<string>();
  let first: SshHostKeyMismatchError | undefined;
  for (;;) {
    let presented: string | null = null;
    const known = matchedFamilies.get(pin.fingerprint);
    const families = HOST_KEY_FAMILIES.filter((f) => !excluded.has(f)).sort(
      (a, b) => Number(b === known) - Number(a === known),
    );
    try {
      return await connectReady(
        {
          ...request,
          hostVerifier: (key) => {
            presented = blobType(key);
            const matches = pin.matches(key);
            if (matches) {
              matchedFamilies.set(pin.fingerprint, familyOf(presented));
            }
            return matches;
          },
          algorithms: pin.algorithms ?? families.flatMap(algorithmsOf),
        },
        signal,
        start,
      );
    } catch (error) {
      if (!(error instanceof SshHostKeyMismatchError)) throw first ?? error;
      first ??= error;
      const family = presented === null ? null : familyOf(presented);
      if (pin.algorithms !== null || family === null) throw first;
      if (!families.includes(family) || families.length === 1) throw first;
      excluded.add(family);
    }
  }
}

interface ConnectAttempt extends ConnectRequest {
  hostVerifier: (key: Buffer) => boolean;
  algorithms: string[];
}

/** Connects, verifies the host key, authenticates and then runs `start`. */
function connectReady<T>(
  request: ConnectAttempt,
  signal: AbortSignal,
  start: StartReady<T>,
): Promise<T> {
  const ssh = new Client();
  return new Promise((resolve, reject) => {
    let presentedKey: string | null = null;
    const cleanup = () => {
      signal.removeEventListener("abort", onAbort);
      ssh.off("error", onError);
      ssh.off("close", onClose);
    };
    const fail = (error: unknown) => {
      cleanup();
      // ssh2 may still report the teardown; it must not become uncaught.
      ssh.on("error", () => undefined);
      ssh.destroy();
      reject(error);
    };
    const onAbort = () => fail(signal.reason);
    const onError = (error: Error & { level?: string }) => {
      if (presentedKey !== null) {
        fail(new SshHostKeyMismatchError(presentedKey));
      } else if (error.level === "client-authentication") {
        fail(new SshAuthenticationError(request.username, { cause: error }));
      } else {
        fail(
          new ConnectionClosedError(
            "socket-closed",
            `ssh connection failed: ${error.message}`,
            { cause: error },
          ),
        );
      }
    };
    const onClose = () =>
      fail(
        new ConnectionClosedError(
          "socket-closed",
          "ssh connection closed before the remote command started",
        ),
      );
    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener("abort", onAbort, { once: true });
    ssh.on("error", onError);
    ssh.once("close", onClose);
    ssh.once("ready", () => {
      start(
        ssh,
        (value) => {
          cleanup();
          resolve(value);
        },
        fail,
      );
    });
    ssh.connect({
      host: request.host,
      port: request.port,
      username: request.username,
      privateKey: request.privateKey,
      passphrase: request.passphrase,
      // The attempt's own timer covers the whole connection.
      readyTimeout: 0,
      strictVendor: request.strictVendor,
      keepaliveInterval: KEEPALIVE_INTERVAL,
      keepaliveCountMax: KEEPALIVE_COUNT_MAX,
      algorithms: {
        // The server chooses its prime, and Node tests that on the main
        // thread, for more than ten seconds at worst.
        kex: {
          append: [],
          prepend: [],
          remove: "diffie-hellman-group-exchange-sha256",
        },
        serverHostKey: request.algorithms as ServerHostKeyAlgorithm[],
        compress: request.compress ? ["zlib@openssh.com", "none"] : ["none"],
      },
      hostVerifier: (key: Buffer) => {
        if (request.hostVerifier(key)) return true;
        presentedKey = fingerprint(key);
        return false;
      },
    });
    // ssh2 writes one SSH packet as several socket writes (length, payload,
    // MAC). With Nagle's algorithm the later ones wait for the server to
    // acknowledge the first, which it delays because the packet is not
    // complete, so every call would wait out the server's delayed ACK.
    ssh.setNoDelay(true);
    guardChannels(ssh);
  });
}

/**
 * ssh2 hands out a channel only once its command runs, and one without a
 * command never shows its error output. A server that sends some after the
 * end of the channel raises an error there, and an error that nobody listens
 * to ends the process, so the listener is there from the start. Check this
 * private part of ssh2 at every upgrade.
 */
const guardChannels = (ssh: Client): void => {
  const { _chanMgr: channels } = ssh as unknown as {
    _chanMgr: { update: (id: number, channel: ClientChannel) => void };
  };
  const update = channels.update.bind(channels);
  channels.update = (id, channel) => {
    channel.stderr.on("error", () => undefined);
    update(id, channel);
  };
};

/** OpenSSH's `SHA256:` fingerprint of a public key blob. */
const fingerprint = (key: Buffer): string =>
  `SHA256:${createHash("sha256").update(key).digest("base64").replace(/=+$/, "")}`;

function parseHostKey(hostKey: string): HostKeyPin {
  const value = hostKey.trim();
  if (/^SHA256:[A-Za-z0-9+/]{43}$/.test(value)) {
    return {
      matches: (key) => fingerprint(key) === value,
      algorithms: null,
      fingerprint: value,
    };
  }
  const parsed = utils.parseKey(value);
  if (!(parsed instanceof Error) && parsed.getPrivatePEM() === null) {
    const expected = parsed.getPublicSSH();
    return {
      matches: (key) => key.equals(expected),
      algorithms: algorithmsOf(familyOf(parsed.type)),
      fingerprint: fingerprint(expected),
    };
  }
  throw new RangeError(
    "invalid ssh host key: expected a SHA256 fingerprint or an OpenSSH public key",
  );
}

/** The same probe as libvirt's `virNetClientSSHHelperCommand` in auto mode. */
function remoteScript(target: SshTarget, options: ConnectOptions): string {
  const socket =
    target.socketPath ??
    (options.readOnly ? DEFAULT_READ_ONLY_SOCKET : DEFAULT_SOCKET);
  const helper = `virt-ssh-helper${options.readOnly ? " -r" : ""} ${shellQuote(options.uri)}`;
  return [
    `if command -v virt-ssh-helper >/dev/null 2>&1; then exec ${helper}; fi`,
    // Debian's netcat needs -q0 to exit when its input closes.
    `if nc -q 2>&1 | grep "requires an argument" >/dev/null 2>&1; then ARG=-q0; else ARG=; fi`,
    `exec nc $ARG -U ${shellQuote(socket)}`,
  ].join("; ");
}

const shellQuote = (value: string): string =>
  `'${value.replaceAll("'", `'\\''`)}'`;

/**
 * The remote command's stdout and stdin as one Duplex. When the command
 * exits or the SSH connection ends, the Duplex is destroyed with an error
 * describing it, so the libvirt connection ends with that error as the
 * cause. Destroying the Duplex closes the SSH connection.
 */
class SshChannelDuplex extends Duplex {
  readonly #ssh: Client;
  readonly #channel: Channel;
  readonly #exit: ExitRecord;
  #stderr = "";

  constructor(ssh: Client, channel: ClientChannel, exit: ExitRecord) {
    super();
    this.#ssh = ssh;
    this.#channel = channel;
    this.#exit = exit;
    channel.on("data", (chunk: Buffer) => {
      if (!this.push(chunk)) channel.pause();
    });
    channel.stderr.on("data", (chunk: Buffer) => {
      this.#stderr = (this.#stderr + chunk.toString("utf8")).slice(
        -STDERR_LIMIT,
      );
    });
    // Channel errors are reported through 'close'.
    channel.on("error", () => undefined);
    channel.on("close", () => this.#ended());
    ssh.on("error", (error) =>
      this.destroy(
        new Error(`ssh connection failed: ${error.message}`, { cause: error }),
      ),
    );
    ssh.on("close", () => this.#ended());
  }

  #ended(): void {
    if (this.destroyed) return;
    const stderr = this.#stderr.trim();
    const status =
      this.#exit.status === null
        ? "ssh connection closed"
        : `remote command exited with ${this.#exit.status}`;
    this.destroy(new Error(stderr ? `${status}: ${stderr}` : status));
  }

  override _read(): void {
    this.#channel.resume();
  }

  override _write(
    chunk: Buffer,
    _encoding: BufferEncoding,
    callback: (error?: Error | null) => void,
  ): void {
    // ssh2 throws from a write to a connection whose peer has just ended
    // it: the channel still counts as open until the socket closes.
    try {
      this.#channel.write(chunk, () => callback());
    } catch (error) {
      callback(asError(error));
    }
  }

  override _final(callback: (error?: Error | null) => void): void {
    try {
      this.#channel.end(() => callback());
    } catch (error) {
      callback(asError(error));
    }
  }

  override _destroy(
    error: Error | null,
    callback: (error?: Error | null) => void,
  ): void {
    if (error) {
      // The peer is gone or unreachable: a graceful goodbye would wait for it.
      this.#ssh.destroy();
    } else {
      this.#ssh.end();
      // A dead peer never answers the goodbye, so drop the socket anyway.
      const timer = setTimeout(() => this.#ssh.destroy(), CLOSE_GRACE);
      timer.unref();
      this.#ssh.once("close", () => clearTimeout(timer));
    }
    callback(error);
  }
}

const asError = (error: unknown): Error =>
  error instanceof Error ? error : new Error(String(error));

/** The SSH session behind `openSshSession`. */
class OpenSshSession implements SshSession {
  readonly closed: Promise<void>;
  readonly #ssh: Client;
  readonly #channels = new Set<Duplex>();
  #closing = false;
  #ended = false;

  constructor(ssh: Client) {
    this.#ssh = ssh;
    // Errors, keepalive timeouts included, are reported through 'close'.
    ssh.on("error", () => undefined);
    this.closed = new Promise((resolve) => {
      ssh.once("close", () => {
        this.#ended = true;
        for (const channel of this.#channels) channel.destroy();
        resolve();
      });
    });
  }

  openStreamLocal(socketPath: string, signal?: AbortSignal): Promise<Duplex> {
    return this.#open(
      (done) => this.#ssh.openssh_forwardOutStreamLocal(socketPath, done),
      signal,
    );
  }

  openTcp(host: string, port: number, signal?: AbortSignal): Promise<Duplex> {
    return this.#open(
      // The first pair names where the connection came from: nowhere, here.
      (done) => this.#ssh.forwardOut("127.0.0.1", 0, host, port, done),
      signal,
    );
  }

  #open(
    request: (done: ClientCallback) => void,
    signal: AbortSignal | undefined,
  ): Promise<Duplex> {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(signal.reason);
        return;
      }
      if (this.#ended || this.#closing) {
        reject(this.#closedError());
        return;
      }
      let opened: Duplex | undefined;
      let aborted = false;
      const onAbort = () => {
        aborted = true;
        if (opened) opened.destroy();
        else reject(signal?.reason);
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      try {
        request((error, channel) => {
          if (error) {
            signal?.removeEventListener("abort", onAbort);
            reject(this.#openError(error));
            return;
          }
          if (aborted) {
            channel.destroy();
            return;
          }
          opened = new ForwardedDuplex(channel);
          this.#channels.add(opened);
          opened.once("close", () => {
            if (opened) this.#channels.delete(opened);
            signal?.removeEventListener("abort", onAbort);
          });
          resolve(opened);
        });
      } catch (error) {
        signal?.removeEventListener("abort", onAbort);
        reject(
          new ConnectionClosedError(
            "socket-closed",
            "ssh session is not connected",
            {
              cause: error,
            },
          ),
        );
      }
    });
  }

  async close(): Promise<void> {
    if (!this.#ended && !this.#closing) {
      this.#closing = true;
      for (const channel of this.#channels) channel.destroy();
      this.#ssh.end();
      // A dead peer never answers the goodbye, so drop the socket anyway.
      const timer = setTimeout(() => this.#ssh.destroy(), CLOSE_GRACE);
      timer.unref();
      void this.closed.then(() => clearTimeout(timer));
    }
    await this.closed;
  }

  #closedError(): ConnectionClosedError {
    return this.#closing
      ? new ConnectionClosedError("local-close", "ssh session was closed")
      : new ConnectionClosedError("socket-closed", "ssh connection closed");
  }

  /**
   * A channel open failure carries the server's reason code and its text.
   * The text is the server's own, so it stays out of the error. Anything
   * else means the session ended, or the server dropped the channel
   * without a refusal.
   */
  #openError(error: Error & { reason?: unknown }): Error {
    if (typeof error.reason === "number") {
      return new SshChannelRefusedError(error.reason);
    }
    if (this.#ended || this.#closing) return this.#closedError();
    return new ConnectionClosedError(
      "socket-closed",
      "ssh connection closed while opening the channel",
      { cause: error },
    );
  }
}

/**
 * A channel to a socket on the host as a Duplex. It ends when the peer closes the
 * channel or the SSH connection ends, and destroying it closes the channel.
 * ssh2's own channel only closes once the peer answers, and not at all when
 * the connection is lost, so this one settles by itself.
 */
class ForwardedDuplex extends Duplex {
  readonly #channel: ClientChannel;

  constructor(channel: ClientChannel) {
    super();
    this.#channel = channel;
    channel.on("data", (chunk: Buffer) => {
      if (!this.push(chunk)) channel.pause();
    });
    channel.on("end", () => this.push(null));
    // Channel errors are reported through 'close'.
    channel.on("error", () => undefined);
    channel.on("close", () => this.destroy());
  }

  override _read(): void {
    this.#channel.resume();
  }

  override _write(
    chunk: Buffer,
    _encoding: BufferEncoding,
    callback: (error?: Error | null) => void,
  ): void {
    this.#channel.write(chunk, () => callback());
  }

  override _final(callback: (error?: Error | null) => void): void {
    this.#channel.end(() => callback());
  }

  override _destroy(
    error: Error | null,
    callback: (error?: Error | null) => void,
  ): void {
    this.#channel.destroy();
    callback(error);
  }
}
