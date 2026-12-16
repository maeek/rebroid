import { createHash } from "node:crypto";
import { Duplex } from "node:stream";
import { type Channel, Client, type ClientChannel, utils } from "ssh2";
import { connect, type ConnectOptions, type LibvirtClient } from "./client";
import {
  ConnectionClosedError,
  SshAuthenticationError,
  SshHostKeyMismatchError,
} from "./errors";

const DEFAULT_SSH_PORT = 22;
const DEFAULT_TIMEOUT = 20_000;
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
   * `SshHostKeyMismatchError` before the client authenticates.
   */
  hostKey: string;
  /**
   * The daemon socket on the remote host for the `nc` fallback. Defaults to
   * `/var/run/libvirt/libvirt-sock` (`libvirt-sock-ro` when read-only).
   */
  socketPath?: string;
}

export interface SshConnectOptions extends ConnectOptions {
  /**
   * Milliseconds for the whole connection attempt: TCP, SSH handshake,
   * authentication, the remote command and the libvirt handshake. Defaults
   * to 20000.
   */
  timeout?: number;
  /** Aborts the connection attempt; the promise rejects with its reason. */
  signal?: AbortSignal;
}

type HostKeyMatcher = (key: Buffer) => boolean;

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
  const { timeout = DEFAULT_TIMEOUT, signal, ...connectOptions } = options;
  const { host, port = DEFAULT_SSH_PORT } = target;
  if (host === "" || /[\s\p{Cc}]/u.test(host)) {
    throw new RangeError(`invalid ssh host ${JSON.stringify(host)}`);
  }
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new RangeError(`invalid ssh port ${port}`);
  }
  if (!Number.isFinite(timeout) || timeout <= 0) {
    throw new RangeError(`invalid ssh timeout ${timeout}`);
  }
  const matchesHostKey = hostKeyMatcher(target.hostKey);
  const privateKey = utils.parseKey(target.privateKey, target.passphrase);
  if (privateKey instanceof Error) {
    throw new RangeError(`invalid ssh private key: ${privateKey.message}`);
  }
  signal?.throwIfAborted();

  const attempt = new AbortController();
  const timedOut = new DOMException(
    `ssh connection to ${host}:${port} timed out after ${timeout} ms`,
    "TimeoutError",
  );
  const timer = setTimeout(() => attempt.abort(timedOut), timeout);
  const onAbort = () => attempt.abort(signal?.reason);
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    const ssh = new Client();
    const channel = await openChannel(
      ssh,
      {
        host,
        port,
        username: target.username,
        privateKey: target.privateKey,
        passphrase: target.passphrase,
        matchesHostKey,
        command: `sh -c ${shellQuote(remoteScript(target, connectOptions))}`,
      },
      attempt.signal,
    );
    const duplex = new SshChannelDuplex(ssh, channel);
    const abortHandshake = () => duplex.destroy(attempt.signal.reason);
    attempt.signal.addEventListener("abort", abortHandshake, { once: true });
    try {
      return await connect(duplex, connectOptions);
    } finally {
      attempt.signal.removeEventListener("abort", abortHandshake);
    }
  } catch (error) {
    if (signal?.aborted) throw signal.reason;
    if (attempt.signal.aborted) {
      throw new ConnectionClosedError("socket-closed", timedOut.message, {
        cause: timedOut,
      });
    }
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

interface ChannelRequest {
  host: string;
  port: number;
  username: string;
  privateKey: string | Buffer;
  passphrase: string | Buffer | undefined;
  matchesHostKey: HostKeyMatcher;
  command: string;
}

/** Connects, verifies the host key, authenticates and starts the command. */
function openChannel(
  ssh: Client,
  request: ChannelRequest,
  signal: AbortSignal,
): Promise<ClientChannel> {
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
        resolve(channel);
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
      hostVerifier: (key: Buffer) => {
        if (request.matchesHostKey(key)) return true;
        presentedKey = fingerprint(key);
        return false;
      },
    });
  });
}

/** OpenSSH's `SHA256:` fingerprint of a public key blob. */
const fingerprint = (key: Buffer): string =>
  `SHA256:${createHash("sha256").update(key).digest("base64").replace(/=+$/, "")}`;

function hostKeyMatcher(hostKey: string): HostKeyMatcher {
  const value = hostKey.trim();
  if (/^SHA256:[A-Za-z0-9+/]{43}$/.test(value)) {
    return (key) => fingerprint(key) === value;
  }
  const parsed = utils.parseKey(value);
  if (!(parsed instanceof Error) && parsed.getPrivatePEM() === null) {
    const expected = parsed.getPublicSSH();
    return (key) => key.equals(expected);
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
  #stderr = "";
  #exit: string | null = null;

  constructor(ssh: Client, channel: ClientChannel) {
    super();
    this.#ssh = ssh;
    this.#channel = channel;
    channel.on("data", (chunk: Buffer) => {
      if (!this.push(chunk)) channel.pause();
    });
    channel.stderr.on("data", (chunk: Buffer) => {
      this.#stderr = (this.#stderr + chunk.toString("utf8")).slice(
        -STDERR_LIMIT,
      );
    });
    channel.on("exit", (code: number | null, signal?: string) => {
      this.#exit = code === null ? `signal ${signal}` : `code ${code}`;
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
      this.#exit === null
        ? "ssh connection closed"
        : `remote command exited with ${this.#exit}`;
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
    this.#ssh.end();
    callback(error);
  }
}
