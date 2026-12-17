import { createHash } from "node:crypto";
import { Duplex } from "node:stream";
import {
  type Channel,
  Client,
  type ClientChannel,
  type ServerHostKeyAlgorithm,
  utils,
} from "ssh2";
import { type ConnectOptions, handshake, type LibvirtClient } from "./client";
import {
  ConnectionClosedError,
  SshAuthenticationError,
  SshHostKeyMismatchError,
} from "./errors";
import { checkAddress, withAttempt } from "./socket";

// The SSH errors live in the main entry too, so callers can check them
// without loading ssh2; they are repeated here for convenience.
export { SshAuthenticationError, SshHostKeyMismatchError } from "./errors";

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
   * may hold, with one more connection per mismatching type.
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
  const { host } = target;
  const port = checkAddress("ssh", host, target.port, DEFAULT_SSH_PORT);
  const pin = parseHostKey(target.hostKey);
  const privateKey = utils.parseKey(target.privateKey, target.passphrase);
  if (privateKey instanceof Error) {
    throw new RangeError(`invalid ssh private key: ${privateKey.message}`);
  }

  return withAttempt(
    `ssh connection to ${host}:${port}`,
    options,
    async (signal) => {
      const { ssh, channel, exit } = await openPinned(
        {
          host,
          port,
          username: target.username,
          privateKey: target.privateKey,
          passphrase: target.passphrase,
          command: `sh -c ${shellQuote(remoteScript(target, options))}`,
        },
        pin,
        signal,
      );
      return handshake(
        new SshChannelDuplex(ssh, channel, exit),
        options,
        signal,
      );
    },
  );
}

/** The remote command's exit, recorded from the moment the channel opens. */
interface ExitRecord {
  status: string | null;
}

interface OpenChannel {
  ssh: Client;
  channel: ClientChannel;
  exit: ExitRecord;
}

interface ChannelRequest {
  host: string;
  port: number;
  username: string;
  privateKey: string | Buffer;
  passphrase: string | Buffer | undefined;
  command: string;
}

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
 * Opens the channel offering only the pinned key's algorithms. A
 * fingerprint-only pin names no algorithm, so when the server presents a
 * key of another type, it retries with the types not yet seen. The first
 * mismatch is the error when none matches.
 */
async function openPinned(
  request: ChannelRequest,
  pin: HostKeyPin,
  signal: AbortSignal,
): Promise<OpenChannel> {
  const excluded = new Set<string>();
  let first: SshHostKeyMismatchError | undefined;
  for (;;) {
    let presented: string | null = null;
    const families = HOST_KEY_FAMILIES.filter((f) => !excluded.has(f));
    try {
      return await openChannel(
        {
          ...request,
          hostVerifier: (key) => {
            presented = blobType(key);
            return pin.matches(key);
          },
          algorithms: pin.algorithms ?? families.flatMap(algorithmsOf),
        },
        signal,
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

interface ChannelAttempt extends ChannelRequest {
  hostVerifier: (key: Buffer) => boolean;
  algorithms: string[];
}

/**
 * Connects, verifies the host key, authenticates and starts the command.
 * The exit status is recorded in the exec callback, before the promise
 * settles: a command that fails at once sends it right after the exec
 * reply, and ssh2 emits that `exit` event only once.
 */
function openChannel(
  request: ChannelAttempt,
  signal: AbortSignal,
): Promise<OpenChannel> {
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
      ssh.exec(request.command, (error, channel) => {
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
        cleanup();
        const exit: ExitRecord = { status: null };
        channel.on("exit", (code: number | null, exitSignal?: string) => {
          exit.status = code === null ? `signal ${exitSignal}` : `code ${code}`;
        });
        resolve({ ssh, channel, exit });
      });
    });
    ssh.connect({
      host: request.host,
      port: request.port,
      username: request.username,
      privateKey: request.privateKey,
      passphrase: request.passphrase,
      // The attempt's own timer covers the whole connection.
      readyTimeout: 0,
      keepaliveInterval: KEEPALIVE_INTERVAL,
      keepaliveCountMax: KEEPALIVE_COUNT_MAX,
      algorithms: {
        serverHostKey: request.algorithms as ServerHostKeyAlgorithm[],
      },
      hostVerifier: (key: Buffer) => {
        if (request.hostVerifier(key)) return true;
        presentedKey = fingerprint(key);
        return false;
      },
    });
  });
}

/** OpenSSH's `SHA256:` fingerprint of a public key blob. */
const fingerprint = (key: Buffer): string =>
  `SHA256:${createHash("sha256").update(key).digest("base64").replace(/=+$/, "")}`;

function parseHostKey(hostKey: string): HostKeyPin {
  const value = hostKey.trim();
  if (/^SHA256:[A-Za-z0-9+/]{43}$/.test(value)) {
    return { matches: (key) => fingerprint(key) === value, algorithms: null };
  }
  const parsed = utils.parseKey(value);
  if (!(parsed instanceof Error) && parsed.getPrivatePEM() === null) {
    const expected = parsed.getPublicSSH();
    return {
      matches: (key) => key.equals(expected),
      algorithms: algorithmsOf(familyOf(parsed.type)),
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
    this.#channel.write(chunk, () => callback());
  }

  override _final(callback: (error?: Error | null) => void): void {
    this.#channel.end(() => callback());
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
